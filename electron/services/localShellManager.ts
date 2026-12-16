import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import { app, BrowserWindow } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { LocalShellType } from '../../shared/types';

interface ManagedLocalShell {
  tabId: string;
  webContentsId: number;
  proc: ChildProcessWithoutNullStreams;
}

export class LocalShellManager {
  private sessions = new Map<string, ManagedLocalShell>();

  private resolvePtyHostExe(): string {
    const candidates = [
      path.join(process.resourcesPath || '', 'pty-host', 'PtyHost.exe'),
      path.join(app.getAppPath(), 'native', 'pty-host', 'PtyHost.exe'),
      path.join(__dirname, '..', '..', '..', 'native', 'pty-host', 'PtyHost.exe'),
      path.join(process.cwd(), 'native', 'pty-host', 'PtyHost.exe'),
    ];
    for (const p of candidates) {
      if (p && fs.existsSync(p)) return p;
    }
    throw new Error('找不到 PtyHost.exe，请先运行 npm run build:pty');
  }

  private resolveShellCommand(shellType: LocalShellType): string {
    switch (shellType) {
      case 'cmd':
        return 'cmd.exe';
      case 'wsl':
        return 'wsl.exe';
      case 'gitbash': {
        const candidates = [
          'C:\\Program Files\\Git\\bin\\bash.exe',
          'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
          'D:\\Program Files\\Git\\bin\\bash.exe',
        ];
        const found = candidates.find((p) => fs.existsSync(p));
        return found ? `"${found}" --login -i` : 'powershell.exe';
      }
      case 'powershell':
      default:
        return 'powershell.exe -NoLogo';
    }
  }

  private sendToWindow(webContentsId: number, channel: string, payload: unknown): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && win.webContents.id === webContentsId) {
        win.webContents.send(channel, payload);
        return;
      }
    }
  }

  open(tabId: string, shellType: LocalShellType, cols: number, rows: number, webContentsId: number): void {
    this.close(tabId);
    const exe = this.resolvePtyHostExe();
    const cmdLine = this.resolveShellCommand(shellType);
    const proc = spawn(exe, [cmdLine, String(Math.max(20, cols)), String(Math.max(8, rows)), os.homedir()], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const session: ManagedLocalShell = { tabId, webContentsId, proc };
    this.sessions.set(tabId, session);

    proc.stdout.on('data', (chunk: Buffer) => {
      this.sendToWindow(webContentsId, 'local-shell:data', { tabId, data: chunk.toString('utf8') });
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      this.sendToWindow(webContentsId, 'local-shell:data', { tabId, data: chunk.toString('utf8') });
    });

    proc.on('exit', () => {
      if (this.sessions.get(tabId) === session) {
        this.sessions.delete(tabId);
        this.sendToWindow(webContentsId, 'local-shell:exit', { tabId });
      }
    });
  }

  write(tabId: string, data: string): void {
    const s = this.sessions.get(tabId);
    if (!s) return;
    try {
      const b64 = Buffer.from(data, 'utf8').toString('base64');
      s.proc.stdin.write(`D:${b64}\n`, 'utf8');
    } catch {
      // ignore
    }
  }

  resize(tabId: string, cols: number, rows: number): void {
    const s = this.sessions.get(tabId);
    if (!s) return;
    try {
      s.proc.stdin.write(`R:${Math.max(10, cols)},${Math.max(4, rows)}\n`, 'utf8');
    } catch {
      // ignore
    }
  }

  close(tabId: string): void {
    const s = this.sessions.get(tabId);
    if (!s) return;
    this.sessions.delete(tabId);
    try {
      s.proc.stdin.write('Q\n', 'utf8');
    } catch {
      // ignore
    }
    setTimeout(() => {
      try {
        if (!s.proc.killed) s.proc.kill();
      } catch {
        // ignore
      }
    }, 400);
  }

  closeAll(): void {
    for (const id of Array.from(this.sessions.keys())) {
      this.close(id);
    }
  }
}
