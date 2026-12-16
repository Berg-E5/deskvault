import crypto from 'crypto';
import { BrowserWindow, dialog } from 'electron';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { Client, ClientChannel, SFTPWrapper } from 'ssh2';
import {
  BatchExecResult,
  DockerContainerItem,
  LocalFileEntry,
  QuickConnectRequest,
  ServerMonitorSnapshot,
  SftpFileEntry,
  TransferProgressPayload,
} from '../../shared/types';
import { execSshCommand, ServerMonitorCollector } from './serverMonitor';
import { VaultService } from './vault';
import { sendWakeOnLan } from './wol';

interface ManagedSshSession {
  tabId: string;
  entryId: string;
  senderWebContentsId: number;
  client: Client;
  jumpClients: Client[];
  shell: ClientChannel | null;
  sftp: SFTPWrapper | null;
}

interface ManagedTunnel {
  id: string;
  server: net.Server;
  client: Client;
  jumpClients: Client[];
  localPort: number;
}

export class SshManager {
  private sessions = new Map<string, ManagedSshSession>();
  private tunnels = new Map<string, ManagedTunnel>();
  private monitor = new ServerMonitorCollector();

  constructor(private readonly vault: VaultService) {}

  async connectEntryClient(entryId: string): Promise<{ client: Client; jumpClients: Client[] }> {
    return this.connectClientWithJump(entryId);
  }

  async runBatchCommand(entryIds: string[], command: string): Promise<BatchExecResult[]> {
    const results: BatchExecResult[] = [];
    let cursor = 0;

    const runOne = async (entryId: string): Promise<BatchExecResult> => {
      const entry = this.vault.getEntry(entryId);
      const name = entry?.name || entryId;
      const start = Date.now();
      if (!entry) {
        return { entryId, entryName: name, ok: false, exitCode: null, stdout: '', stderr: '', durationMs: 0, error: '会话不存在' };
      }
      let client: Client | null = null;
      let jumpClients: Client[] = [];
      try {
        const conn = await this.connectClientWithJump(entryId);
        client = conn.client;
        jumpClients = conn.jumpClients;
        const execRes = await new Promise<{ exitCode: number | null; stdout: string; stderr: string }>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('命令执行超时 (60s)')), 60000);
          client!.exec(command, (err, stream) => {
            if (err) {
              clearTimeout(timer);
              reject(err);
              return;
            }
            const outChunks: Buffer[] = [];
            const errChunks: Buffer[] = [];
            let code: number | null = null;
            stream.on('data', (d: Buffer) => outChunks.push(Buffer.isBuffer(d) ? d : Buffer.from(d)));
            stream.stderr.on('data', (d: Buffer) => errChunks.push(Buffer.isBuffer(d) ? d : Buffer.from(d)));
            stream.on('exit', (c: number | null) => {
              code = c;
            });
            stream.on('close', () => {
              clearTimeout(timer);
              resolve({
                exitCode: code,
                stdout: Buffer.concat(outChunks).toString('utf8'),
                stderr: Buffer.concat(errChunks).toString('utf8'),
              });
            });
          });
        });
        return {
          entryId,
          entryName: name,
          ok: execRes.exitCode === 0 || execRes.exitCode === null,
          exitCode: execRes.exitCode,
          stdout: execRes.stdout,
          stderr: execRes.stderr,
          durationMs: Date.now() - start,
        };
      } catch (err) {
        return {
          entryId,
          entryName: name,
          ok: false,
          exitCode: null,
          stdout: '',
          stderr: '',
          durationMs: Date.now() - start,
          error: err instanceof Error ? err.message : String(err),
        };
      } finally {
        try {
          client?.end();
        } catch {
          // ignore
        }
        for (const jc of jumpClients) {
          try {
            jc.end();
          } catch {
            // ignore
          }
        }
      }
    };

    const worker = async () => {
      while (cursor < entryIds.length) {
        const id = entryIds[cursor++];
        if (id) results.push(await runOne(id));
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, entryIds.length) }, () => worker()));
    return results;
  }

  private async ensureRemoteDir(sftp: SFTPWrapper, dirPath: string): Promise<void> {
    const parts = dirPath.split('/').filter(Boolean);
    let cur = '';
    for (const part of parts) {
      cur += `/${part}`;
      await new Promise<void>((resolve) => {
        sftp.mkdir(cur, () => resolve()); // ignore if already exists
      });
    }
  }

  private walkLocalDir(baseDir: string): Array<{ localPath: string; relPosix: string; size: number }> {
    const out: Array<{ localPath: string; relPosix: string; size: number }> = [];
    const walk = (dir: string, relPrefix: string) => {
      for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, item.name);
        const rel = relPrefix ? `${relPrefix}/${item.name}` : item.name;
        if (item.isDirectory()) {
          walk(full, rel);
        } else if (item.isFile()) {
          try {
            const st = fs.statSync(full);
            out.push({ localPath: full, relPosix: rel, size: st.size });
          } catch {
            // skip
          }
        }
      }
    };
    walk(baseDir, '');
    return out;
  }

  private async walkRemoteDir(
    sftp: SFTPWrapper,
    remoteDir: string,
    relPrefix = '',
  ): Promise<Array<{ remotePath: string; relPath: string; size: number }>> {
    const out: Array<{ remotePath: string; relPath: string; size: number }> = [];
    const list = await new Promise<SftpFileEntry[]>((resolve, reject) => {
      sftp.readdir(remoteDir, (err, items) => {
        if (err) reject(err);
        else {
          const cleanBase = remoteDir.endsWith('/') ? remoteDir.slice(0, -1) : remoteDir;
          resolve(
            items.map((it) => ({
              name: it.filename,
              path: `${cleanBase}/${it.filename}`,
              isDirectory: (it.attrs.mode & 0o40000) === 0o40000,
              size: it.attrs.size,
              modifyTime: it.attrs.mtime * 1000,
              permissions: '',
            })),
          );
        }
      });
    });

    for (const item of list) {
      const rel = relPrefix ? path.join(relPrefix, item.name) : item.name;
      if (item.isDirectory) {
        const sub = await this.walkRemoteDir(sftp, item.path, rel);
        out.push(...sub);
      } else {
        out.push({ remotePath: item.path, relPath: rel, size: item.size });
      }
    }
    return out;
  }

  async uploadSftpFolder(
    tabId: string,
    remoteDir: string,
    localDirInput?: string,
    win?: BrowserWindow | null,
    webContentsId?: number,
  ): Promise<{ canceled: boolean; uploadedCount: number }> {
    const sftp = this.requireSftp(tabId);
    let localDir = localDirInput;
    if (!localDir) {
      const openRes = await dialog.showOpenDialog(win || (undefined as never), {
        title: '选择要递归上传的本地文件夹',
        properties: ['openDirectory'],
      });
      if (openRes.canceled || openRes.filePaths.length === 0) {
        return { canceled: true, uploadedCount: 0 };
      }
      localDir = openRes.filePaths[0];
    }

    const folderName = path.basename(localDir);
    const cleanBase = remoteDir.endsWith('/') ? remoteDir.slice(0, -1) : remoteDir;
    const remoteRoot = `${cleanBase}/${folderName}`;
    await this.ensureRemoteDir(sftp, remoteRoot);

    const files = this.walkLocalDir(localDir);
    const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
    const transferId = crypto.randomUUID();
    const startTime = Date.now();
    let doneBytes = 0;

    const emitProg = (fileName: string, completedFiles: number, bytesTransferred: number, done: boolean, error?: string) => {
      if (!webContentsId) return;
      const elapsedSec = Math.max(0.1, (Date.now() - startTime) / 1000);
      const payload: TransferProgressPayload = {
        tabId,
        transferId,
        direction: 'upload',
        fileName,
        completedFiles,
        totalFiles: files.length,
        bytesTransferred,
        totalBytes,
        speedBytesPerSec: Math.round(bytesTransferred / elapsedSec),
        done,
        error,
      };
      this.sendToWindow(webContentsId, 'sftp:progress', payload);
    };

    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const remoteFile = `${remoteRoot}/${f.relPosix}`;
        const remoteParent = path.posix.dirname(remoteFile);
        await this.ensureRemoteDir(sftp, remoteParent);
        emitProg(f.relPosix, i, doneBytes, false);
        await new Promise<void>((resolve, reject) => {
          sftp.fastPut(
            f.localPath,
            remoteFile,
            {
              step: (transferred) => {
                emitProg(f.relPosix, i, doneBytes + transferred, false);
              },
            },
            (err) => (err ? reject(err) : resolve()),
          );
        });
        doneBytes += f.size;
      }
      emitProg(folderName, files.length, totalBytes, true);
      return { canceled: false, uploadedCount: files.length };
    } catch (err) {
      emitProg(folderName, 0, doneBytes, true, err instanceof Error ? err.message : String(err));
      throw err;
    }
  }

  async downloadSftpFolder(
    tabId: string,
    remoteFolderPath: string,
    targetLocalParent?: string,
    win?: BrowserWindow | null,
    webContentsId?: number,
  ): Promise<{ canceled: boolean; downloadedCount: number; localPath?: string }> {
    const sftp = this.requireSftp(tabId);
    let localParent = targetLocalParent;
    if (!localParent) {
      const openRes = await dialog.showOpenDialog(win || (undefined as never), {
        title: '选择保存远程文件夹的本地目录',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (openRes.canceled || openRes.filePaths.length === 0) {
        return { canceled: true, downloadedCount: 0 };
      }
      localParent = openRes.filePaths[0];
    }

    const folderName = path.posix.basename(remoteFolderPath) || 'remote-folder';
    const localRoot = path.join(localParent, folderName);
    fs.mkdirSync(localRoot, { recursive: true });

    const files = await this.walkRemoteDir(sftp, remoteFolderPath);
    const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
    const transferId = crypto.randomUUID();
    const startTime = Date.now();
    let doneBytes = 0;

    const emitProg = (fileName: string, completedFiles: number, bytesTransferred: number, done: boolean, error?: string) => {
      if (!webContentsId) return;
      const elapsedSec = Math.max(0.1, (Date.now() - startTime) / 1000);
      const payload: TransferProgressPayload = {
        tabId,
        transferId,
        direction: 'download',
        fileName,
        completedFiles,
        totalFiles: files.length,
        bytesTransferred,
        totalBytes,
        speedBytesPerSec: Math.round(bytesTransferred / elapsedSec),
        done,
        error,
      };
      this.sendToWindow(webContentsId, 'sftp:progress', payload);
    };

    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const localFile = path.join(localRoot, f.relPath);
        fs.mkdirSync(path.dirname(localFile), { recursive: true });
        emitProg(f.relPath, i, doneBytes, false);
        await new Promise<void>((resolve, reject) => {
          sftp.fastGet(
            f.remotePath,
            localFile,
            {
              step: (transferred) => {
                emitProg(f.relPath, i, doneBytes + transferred, false);
              },
            },
            (err) => (err ? reject(err) : resolve()),
          );
        });
        doneBytes += f.size;
      }
      emitProg(folderName, files.length, totalBytes, true);
      return { canceled: false, downloadedCount: files.length, localPath: localRoot };
    } catch (err) {
      emitProg(folderName, 0, doneBytes, true, err instanceof Error ? err.message : String(err));
      throw err;
    }
  }

  async getMonitorSnapshot(tabId: string): Promise<ServerMonitorSnapshot> {
    const s = this.sessions.get(tabId);
    if (!s) throw new Error('SSH 会话未连接');
    return this.monitor.collect(tabId, s.client);
  }

  async killRemoteProcess(tabId: string, pid: number): Promise<void> {
    const s = this.sessions.get(tabId);
    if (!s) throw new Error('SSH 会话未连接');
    if (!Number.isInteger(pid) || pid <= 1) throw new Error('不允许终止系统关键进程');
    await execSshCommand(s.client, `kill -9 ${pid}`);
  }

  async listDockerContainers(tabId: string): Promise<{ available: boolean; containers: DockerContainerItem[] }> {
    const s = this.sessions.get(tabId);
    if (!s) throw new Error('SSH 会话未连接');
    const raw = await execSshCommand(
      s.client,
      `command -v docker >/dev/null 2>&1 || { echo "__NO_DOCKER__"; exit 0; }; docker ps -a --format '{{.ID}}|||{{.Names}}|||{{.Image}}|||{{.State}}|||{{.Status}}|||{{.Ports}}' 2>&1`,
      8000,
    );
    const trimmed = raw.trim();
    if (!trimmed || trimmed.includes('__NO_DOCKER__')) {
      return { available: false, containers: [] };
    }
    if (trimmed.toLowerCase().includes('permission denied') || trimmed.toLowerCase().includes('cannot connect')) {
      throw new Error(trimmed.split('\n')[0]);
    }
    const containers: DockerContainerItem[] = [];
    for (const line of trimmed.split(/\r?\n/)) {
      const p = line.split('|||');
      if (p.length < 5) continue;
      containers.push({
        id: p[0].trim(),
        name: p[1].trim(),
        image: p[2].trim(),
        state: p[3].trim().toLowerCase(),
        status: p[4].trim(),
        ports: (p[5] || '').trim(),
      });
    }
    return { available: true, containers };
  }

  async dockerAction(tabId: string, containerId: string, action: 'start' | 'stop' | 'restart'): Promise<string> {
    const s = this.sessions.get(tabId);
    if (!s) throw new Error('SSH 会话未连接');
    if (!/^[a-zA-Z0-9_.-]+$/.test(containerId)) throw new Error('无效容器 ID');
    return execSshCommand(s.client, `docker ${action} ${containerId} 2>&1`, 20000);
  }

  async dockerLogs(tabId: string, containerId: string, tail = 200): Promise<string> {
    const s = this.sessions.get(tabId);
    if (!s) throw new Error('SSH 会话未连接');
    if (!/^[a-zA-Z0-9_.-]+$/.test(containerId)) throw new Error('无效容器 ID');
    return execSshCommand(s.client, `docker logs --tail ${Math.min(1000, Math.max(20, tail))} ${containerId} 2>&1`, 12000);
  }

  async resolveRemotePath(tabId: string, candidatePath: string): Promise<string | null> {
    const s = this.sessions.get(tabId);
    if (!s?.sftp) return null;
    return new Promise((resolve) => {
      s.sftp!.realpath(candidatePath, (err, absPath) => {
        if (err || !absPath) resolve(null);
        else resolve(absPath);
      });
    });
  }

  private sendToWindow(webContentsId: number, channel: string, payload: unknown): void {
    const allWins = BrowserWindow.getAllWindows();
    for (const win of allWins) {
      if (!win.isDestroyed() && win.webContents.id === webContentsId) {
        win.webContents.send(channel, payload);
        return;
      }
    }
  }

  private async connectClientWithJump(
    entryId: string,
    visited = new Set<string>(),
  ): Promise<{ client: Client; jumpClients: Client[] }> {
    if (visited.has(entryId)) {
      throw new Error('检测到循环跳板机配置');
    }
    visited.add(entryId);

    const entry = this.vault.getEntry(entryId);
    if (!entry) throw new Error('会话不存在');
    const creds = this.vault.resolveEntryCredentials(entryId);

    if (entry.config.wolEnabled && entry.config.wolMac) {
      try {
        await sendWakeOnLan(entry.config.wolMac, entry.config.wolBroadcast);
      } catch {
        // non-fatal WOL error
      }
    }

    const jumpClients: Client[] = [];
    let sock: ClientChannel | undefined;

    if (entry.config.jumpEntryId) {
      const jump = await this.connectClientWithJump(entry.config.jumpEntryId, visited);
      jumpClients.push(...jump.jumpClients, jump.client);
      sock = await new Promise<ClientChannel>((resolve, reject) => {
        jump.client.forwardOut('127.0.0.1', 0, entry.host, entry.port || 22, (err, stream) => {
          if (err) reject(new Error(`跳板机转发失败: ${err.message}`));
          else resolve(stream);
        });
      });
    }

    const client = await this.connectRawClient({
      host: entry.host,
      port: entry.port || 22,
      username: creds.username || 'root',
      password: creds.password,
      privateKey: creds.privateKey,
      passphrase: creds.passphrase,
      keepAliveInterval: entry.config.keepAliveInterval ?? 20,
      sock,
    });

    this.vault.markEntryConnected(entryId);
    return { client, jumpClients };
  }

  private connectRawClient(opts: {
    host: string;
    port: number;
    username: string;
    password?: string;
    privateKey?: string;
    passphrase?: string;
    keepAliveInterval?: number;
    sock?: ClientChannel;
  }): Promise<Client> {
    return new Promise((resolve, reject) => {
      const client = new Client();
      let settled = false;

      client.on('ready', () => {
        settled = true;
        resolve(client);
      });

      client.on('error', (err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      });

      const connectCfg: Parameters<Client['connect']>[0] = {
        username: opts.username || 'root',
        readyTimeout: 15000,
        keepaliveInterval: (opts.keepAliveInterval ?? 20) * 1000,
        tryKeyboard: true,
      };

      if (opts.sock) {
        connectCfg.sock = opts.sock;
      } else {
        connectCfg.host = opts.host;
        connectCfg.port = opts.port || 22;
      }

      if (opts.privateKey) {
        connectCfg.privateKey = opts.privateKey;
        if (opts.passphrase) connectCfg.passphrase = opts.passphrase;
      } else if (opts.password) {
        connectCfg.password = opts.password;
      }

      client.on('keyboard-interactive', (_name, _instr, _lang, prompts, finish) => {
        finish(prompts.map(() => opts.password || ''));
      });

      client.connect(connectCfg);
    });
  }

  /**
   * Opens a local TCP port forwarding tunnel through a saved SSH entry to remoteHost:remotePort.
   * Used by RDP/VNC sessions configured with sshTunnelEntryId.
   */
  async openLocalTunnel(
    tunnelId: string,
    sshEntryId: string,
    remoteHost: string,
    remotePort: number,
  ): Promise<{ localHost: string; localPort: number }> {
    this.closeTunnel(tunnelId);
    const { client, jumpClients } = await this.connectClientWithJump(sshEntryId);

    const server = net.createServer((localSocket) => {
      client.forwardOut('127.0.0.1', 0, remoteHost, remotePort, (err, stream) => {
        if (err) {
          localSocket.destroy();
          return;
        }
        localSocket.pipe(stream).pipe(localSocket);
        localSocket.on('error', () => stream.end());
        stream.on('error', () => localSocket.destroy());
      });
    });

    await new Promise<void>((resolve, reject) => {
      server.once('listening', () => resolve());
      server.once('error', (err) => reject(err));
      server.listen(0, '127.0.0.1');
    });

    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      server.close();
      client.end();
      throw new Error('无法分配本地隧道端口');
    }

    this.tunnels.set(tunnelId, { id: tunnelId, server, client, jumpClients, localPort: addr.port });
    return { localHost: '127.0.0.1', localPort: addr.port };
  }

  closeTunnel(tunnelId: string): void {
    const t = this.tunnels.get(tunnelId);
    if (!t) return;
    this.tunnels.delete(tunnelId);
    try {
      t.server.close();
    } catch {
      // ignore
    }
    try {
      t.client.end();
    } catch {
      // ignore
    }
    for (const jc of t.jumpClients) {
      try {
        jc.end();
      } catch {
        // ignore
      }
    }
  }

  async openShell(
    tabId: string,
    entryId: string,
    cols: number,
    rows: number,
    senderWebContentsId: number,
    quick?: QuickConnectRequest,
  ): Promise<void> {
    this.closeSession(tabId);
    const entry = quick ? null : this.vault.getEntry(entryId);
    if (!quick && !entry) throw new Error('会话不存在');

    const targetLabel = quick ? '快速连接主机' : entry!.name;
    this.sendToWindow(senderWebContentsId, 'ssh:status', {
      tabId,
      status: 'connecting',
      message: entry?.config.jumpEntryId
        ? `正在通过跳板机连接 ${targetLabel}...`
        : `正在连接 ${targetLabel}...`,
    });

    try {
      const { client, jumpClients } = quick
        ? {
            client: await this.connectRawClient({
              host: quick.host,
              port: quick.port || 22,
              username: quick.username || 'root',
              password: quick.password,
            }),
            jumpClients: [],
          }
        : await this.connectClientWithJump(entryId);

      const session: ManagedSshSession = {
        tabId,
        entryId,
        senderWebContentsId,
        client,
        jumpClients,
        shell: null,
        sftp: null,
      };
      this.sessions.set(tabId, session);

      client.on('close', () => {
        if (this.sessions.get(tabId) === session) {
          this.sessions.delete(tabId);
          this.sendToWindow(senderWebContentsId, 'ssh:status', { tabId, status: 'disconnected', message: '连接已关闭' });
        }
      });

      client.on('error', (err) => {
        this.sendToWindow(senderWebContentsId, 'ssh:status', { tabId, status: 'error', message: err.message });
      });

      client.shell({ term: 'xterm-256color', cols, rows }, (err, stream) => {
        if (err) {
          this.sendToWindow(senderWebContentsId, 'ssh:status', { tabId, status: 'error', message: err.message });
          this.closeSession(tabId);
          return;
        }
        session.shell = stream;
        this.sendToWindow(senderWebContentsId, 'ssh:status', { tabId, status: 'connected' });

        stream.on('data', (chunk: Buffer) => {
          this.sendToWindow(senderWebContentsId, 'ssh:data', { tabId, data: chunk.toString('utf8') });
        });
        stream.stderr.on('data', (chunk: Buffer) => {
          this.sendToWindow(senderWebContentsId, 'ssh:data', { tabId, data: chunk.toString('utf8') });
        });
        stream.on('close', () => {
          this.sendToWindow(senderWebContentsId, 'ssh:status', {
            tabId,
            status: 'disconnected',
            message: '终端会话已结束',
          });
          this.closeSession(tabId);
        });

        if (entry?.config.startupCommand) {
          stream.write(`${entry.config.startupCommand}\n`);
        }
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.sendToWindow(senderWebContentsId, 'ssh:status', { tabId, status: 'error', message: msg });
      throw err;
    }
  }

  writeShell(tabId: string, data: string): void {
    const s = this.sessions.get(tabId);
    if (s?.shell) {
      s.shell.write(data);
    }
  }

  resizeShell(tabId: string, cols: number, rows: number): void {
    const s = this.sessions.get(tabId);
    if (s?.shell) {
      try {
        s.shell.setWindow(rows, cols, 0, 0);
      } catch {
        // ignore
      }
    }
  }

  async openSftp(tabId: string, entryId: string, senderWebContentsId: number): Promise<string> {
    let session = this.sessions.get(tabId);
    if (!session) {
      const { client, jumpClients } = await this.connectClientWithJump(entryId);
      session = { tabId, entryId, senderWebContentsId, client, jumpClients, shell: null, sftp: null };
      this.sessions.set(tabId, session);
    }

    if (!session.sftp) {
      const sftp = await new Promise<SFTPWrapper>((resolve, reject) => {
        session!.client.sftp((err, wrapper) => {
          if (err) reject(err);
          else resolve(wrapper);
        });
      });
      session.sftp = sftp;
    }

    const entry = this.vault.getEntry(entryId);
    const defaultPath = entry?.config.sftpDefaultPath?.trim();
    if (defaultPath) return defaultPath;

    return new Promise<string>((resolve) => {
      session!.sftp!.realpath('.', (err, absPath) => {
        resolve(err || !absPath ? '/' : absPath);
      });
    });
  }

  private requireSftp(tabId: string): SFTPWrapper {
    const s = this.sessions.get(tabId);
    if (!s?.sftp) throw new Error('SFTP 会话未连接');
    return s.sftp;
  }

  listSftpDir(tabId: string, remotePath: string): Promise<SftpFileEntry[]> {
    const sftp = this.requireSftp(tabId);
    return new Promise((resolve, reject) => {
      sftp.readdir(remotePath, (err, list) => {
        if (err) {
          reject(err);
          return;
        }
        const entries: SftpFileEntry[] = list
          .map((item) => {
            const isDirectory = (item.attrs.mode & 0o40000) === 0o40000;
            const cleanBase = remotePath.endsWith('/') ? remotePath.slice(0, -1) : remotePath;
            return {
              name: item.filename,
              path: `${cleanBase}/${item.filename}` || `/${item.filename}`,
              isDirectory,
              size: item.attrs.size,
              modifyTime: item.attrs.mtime * 1000,
              permissions: (item.attrs.mode & 0o777).toString(8).padStart(3, '0'),
            };
          })
          .sort((a, b) => {
            if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
            return a.name.localeCompare(b.name);
          });
        resolve(entries);
      });
    });
  }

  readSftpText(tabId: string, remotePath: string): Promise<string> {
    const sftp = this.requireSftp(tabId);
    return new Promise((resolve, reject) => {
      sftp.stat(remotePath, (statErr, stats) => {
        if (statErr) {
          reject(statErr);
          return;
        }
        if (stats.size > 2 * 1024 * 1024) {
          reject(new Error('文件超过 2 MB，请先下载到本地编辑器打开'));
          return;
        }
        const chunks: Buffer[] = [];
        const rs = sftp.createReadStream(remotePath);
        rs.on('data', (chunk: Buffer) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        rs.on('error', reject);
        rs.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      });
    });
  }

  writeSftpText(tabId: string, remotePath: string, content: string): Promise<void> {
    const sftp = this.requireSftp(tabId);
    return new Promise((resolve, reject) => {
      const ws = sftp.createWriteStream(remotePath);
      ws.on('error', reject);
      ws.on('close', () => resolve());
      ws.end(Buffer.from(content, 'utf8'));
    });
  }

  mkdirSftp(tabId: string, remotePath: string): Promise<void> {
    const sftp = this.requireSftp(tabId);
    return new Promise((resolve, reject) => {
      sftp.mkdir(remotePath, (err) => (err ? reject(err) : resolve()));
    });
  }

  renameSftp(tabId: string, oldPath: string, newPath: string): Promise<void> {
    const sftp = this.requireSftp(tabId);
    return new Promise((resolve, reject) => {
      sftp.rename(oldPath, newPath, (err) => (err ? reject(err) : resolve()));
    });
  }

  deleteSftp(tabId: string, remotePath: string, isDirectory: boolean): Promise<void> {
    const sftp = this.requireSftp(tabId);
    return new Promise((resolve, reject) => {
      if (isDirectory) {
        sftp.rmdir(remotePath, (err) => (err ? reject(err) : resolve()));
      } else {
        sftp.unlink(remotePath, (err) => (err ? reject(err) : resolve()));
      }
    });
  }

  async downloadSftpFile(
    tabId: string,
    remotePath: string,
    win?: BrowserWindow | null,
    targetLocalDir?: string,
  ): Promise<{ canceled: boolean; localPath?: string }> {
    const sftp = this.requireSftp(tabId);
    const defaultName = path.posix.basename(remotePath);
    let destPath: string;

    if (targetLocalDir) {
      destPath = path.join(targetLocalDir, defaultName);
    } else {
      const saveRes = await dialog.showSaveDialog(win || (undefined as never), {
        title: '下载远程文件',
        defaultPath: defaultName,
      });
      if (saveRes.canceled || !saveRes.filePath) {
        return { canceled: true };
      }
      destPath = saveRes.filePath;
    }

    await new Promise<void>((resolve, reject) => {
      sftp.fastGet(remotePath, destPath, (err) => (err ? reject(err) : resolve()));
    });
    return { canceled: false, localPath: destPath };
  }

  async uploadSftpFiles(
    tabId: string,
    remoteDir: string,
    localPaths?: string[],
    win?: BrowserWindow | null,
  ): Promise<{ uploaded: string[] }> {
    const sftp = this.requireSftp(tabId);
    let files = localPaths;
    if (!files || files.length === 0) {
      const openRes = await dialog.showOpenDialog(win || (undefined as never), {
        title: '选择要上传的文件',
        properties: ['openFile', 'multiSelections'],
      });
      if (openRes.canceled || openRes.filePaths.length === 0) {
        return { uploaded: [] };
      }
      files = openRes.filePaths;
    }

    const uploaded: string[] = [];
    const cleanBase = remoteDir.endsWith('/') ? remoteDir.slice(0, -1) : remoteDir;
    for (const localFile of files) {
      if (!fs.existsSync(localFile) || fs.statSync(localFile).isDirectory()) continue;
      const remoteTarget = `${cleanBase}/${path.basename(localFile)}`;
      await new Promise<void>((resolve, reject) => {
        sftp.fastPut(localFile, remoteTarget, (err) => (err ? reject(err) : resolve()));
      });
      uploaded.push(remoteTarget);
    }
    return { uploaded };
  }

  listLocalDir(dirPath?: string): { currentPath: string; drives: string[]; files: LocalFileEntry[] } {
    const target = dirPath && fs.existsSync(dirPath) ? path.resolve(dirPath) : os.homedir();
    const drives: string[] = [];
    if (process.platform === 'win32') {
      for (let code = 67; code <= 90; code++) {
        const d = `${String.fromCharCode(code)}:\\`;
        if (fs.existsSync(d)) drives.push(d);
      }
    } else {
      drives.push('/');
    }

    const items = fs.readdirSync(target, { withFileTypes: true });
    const files: LocalFileEntry[] = [];
    for (const dirent of items) {
      const full = path.join(target, dirent.name);
      try {
        const st = fs.statSync(full);
        files.push({
          name: dirent.name,
          path: full,
          isDirectory: dirent.isDirectory(),
          size: st.size,
          modifyTime: st.mtimeMs,
        });
      } catch {
        // skip inaccessible system files
      }
    }
    files.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return { currentPath: target, drives, files };
  }

  closeSession(tabId: string): void {
    this.monitor.clearTab(tabId);
    const s = this.sessions.get(tabId);
    if (!s) return;
    this.sessions.delete(tabId);
    try {
      s.shell?.end();
    } catch {
      // ignore
    }
    try {
      s.client.end();
    } catch {
      // ignore
    }
    for (const jc of s.jumpClients) {
      try {
        jc.end();
      } catch {
        // ignore
      }
    }
  }

  closeAll(): void {
    for (const tabId of Array.from(this.sessions.keys())) {
      this.closeSession(tabId);
    }
    for (const tid of Array.from(this.tunnels.keys())) {
      this.closeTunnel(tid);
    }
  }
}
