import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import crypto from 'crypto';
import { app, BrowserWindow, clipboard, dialog, nativeImage, screen } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import readline from 'readline';
import { QuickConnectRequest, RdpBounds, RdpEventPayload } from '../../shared/types';
import { SshManager } from './sshManager';
import { VaultService } from './vault';
import { sendWakeOnLan } from './wol';

interface ManagedRdpSession {
  tabId: string;
  entryId: string;
  ownerWindow: BrowserWindow;
  proc: ChildProcessWithoutNullStreams;
  ready: boolean;
  pendingCommands: Record<string, unknown>[];
  lastCssBounds: RdpBounds | null;
  tunnelId: string | null;
}

export class RdpManager {
  private sessions = new Map<string, ManagedRdpSession>();
  private screenshotWaiters = new Map<string, (res: { pngBase64?: string; error?: string }) => void>();
  private overlaysByWindow = new Map<number, boolean>();
  private minimizedByWindow = new Map<number, boolean>();
  private hookedWindows = new Set<number>();

  constructor(
    private readonly vault: VaultService,
    private readonly sshManager: SshManager,
  ) {}

  private ensureWindowHooks(win: BrowserWindow): void {
    if (win.isDestroyed() || this.hookedWindows.has(win.id)) return;
    this.hookedWindows.add(win.id);

    const syncWin = () => this.syncWindowBounds(win.id);
    win.on('move', syncWin);
    win.on('resize', syncWin);
    win.on('maximize', syncWin);
    win.on('unmaximize', syncWin);
    win.on('enter-full-screen', syncWin);
    win.on('leave-full-screen', syncWin);

    win.on('minimize', () => {
      this.minimizedByWindow.set(win.id, true);
      this.syncWindowVisibility(win.id);
    });
    win.on('hide', () => {
      this.minimizedByWindow.set(win.id, true);
      this.syncWindowVisibility(win.id);
    });
    win.on('restore', () => {
      this.minimizedByWindow.set(win.id, false);
      this.syncWindowBounds(win.id);
    });
    win.on('show', () => {
      this.minimizedByWindow.set(win.id, false);
      this.syncWindowBounds(win.id);
    });
    win.on('closed', () => {
      this.hookedWindows.delete(win.id);
      this.overlaysByWindow.delete(win.id);
      this.minimizedByWindow.delete(win.id);
      this.closeByWindow(win.id);
    });
  }

  private toPhysicalScreenBounds(win: BrowserWindow, cssBounds: RdpBounds): RdpBounds {
    if (win.isDestroyed()) {
      return { ...cssBounds, visible: false };
    }
    const content = win.getContentBounds();
    const dipRect = {
      x: Math.round(content.x + cssBounds.x),
      y: Math.round(content.y + cssBounds.y),
      width: Math.max(100, Math.round(cssBounds.width)),
      height: Math.max(100, Math.round(cssBounds.height)),
    };
    const phys = screen.dipToScreenRect(win, dipRect);
    const blocked =
      Boolean(this.overlaysByWindow.get(win.id)) ||
      Boolean(this.minimizedByWindow.get(win.id)) ||
      win.isMinimized();
    return {
      x: phys.x,
      y: phys.y,
      width: Math.max(100, phys.width),
      height: Math.max(100, phys.height),
      visible: cssBounds.visible && !blocked,
      resizeRemote: cssBounds.resizeRemote,
    };
  }

  private syncWindowBounds(windowId: number): void {
    for (const session of this.sessions.values()) {
      if (session.ownerWindow.isDestroyed() || session.ownerWindow.id !== windowId || !session.lastCssBounds) continue;
      const phys = this.toPhysicalScreenBounds(session.ownerWindow, session.lastCssBounds);
      this.sendCommand(session, {
        cmd: 'bounds',
        x: phys.x,
        y: phys.y,
        width: phys.width,
        height: phys.height,
        visible: phys.visible,
        resizeRemote: phys.resizeRemote !== false,
      });
    }
  }

  private syncWindowVisibility(windowId: number): void {
    for (const session of this.sessions.values()) {
      if (session.ownerWindow.isDestroyed() || session.ownerWindow.id !== windowId) continue;
      const blocked =
        Boolean(this.overlaysByWindow.get(windowId)) ||
        Boolean(this.minimizedByWindow.get(windowId)) ||
        session.ownerWindow.isMinimized();
      const shouldShow = !blocked && Boolean(session.lastCssBounds?.visible);
      this.sendCommand(session, { cmd: 'visibility', visible: shouldShow });
    }
  }

  private resolveRdpHostExe(): string {
    const candidates = [
      path.join(process.resourcesPath || '', 'rdp-host', 'RdpHost.exe'),
      path.join(app.getAppPath(), 'native', 'rdp-host', 'RdpHost.exe'),
      path.join(__dirname, '..', '..', '..', 'native', 'rdp-host', 'RdpHost.exe'),
      path.join(process.cwd(), 'native', 'rdp-host', 'RdpHost.exe'),
    ];
    for (const p of candidates) {
      if (p && fs.existsSync(p)) return p;
    }
    throw new Error('找不到 RdpHost.exe，请先运行 npm run build:rdp 编译原生 RDP 组件');
  }

  private getWindowHwndString(win: BrowserWindow): string {
    const buf = win.getNativeWindowHandle();
    const hwnd = buf.length >= 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0));
    return hwnd.toString();
  }

  private emitToWindow(win: BrowserWindow, payload: RdpEventPayload): void {
    if (!win.isDestroyed()) {
      win.webContents.send('rdp:event', payload);
    }
  }

  private sendCommand(session: ManagedRdpSession, cmd: Record<string, unknown>): void {
    if (!session.ready) {
      session.pendingCommands.push(cmd);
      return;
    }
    try {
      session.proc.stdin.write(`${JSON.stringify(cmd)}\n`, 'utf8');
    } catch {
      // ignore
    }
  }

  async startSession(
    ownerWindow: BrowserWindow,
    tabId: string,
    entryId: string,
    cssBounds: RdpBounds,
    quick?: QuickConnectRequest,
  ): Promise<void> {
    this.ensureWindowHooks(ownerWindow);
    this.closeSession(tabId);

    const entry = quick ? null : this.vault.getEntry(entryId);
    if (!quick && !entry) throw new Error('会话不存在');
    const creds = quick
      ? { username: quick.username || '', domain: quick.domain || '', password: quick.password || '' }
      : this.vault.resolveEntryCredentials(entryId);

    if (entry?.config.wolEnabled && entry.config.wolMac) {
      try {
        await sendWakeOnLan(entry.config.wolMac, entry.config.wolBroadcast);
      } catch {
        // ignore WOL failure
      }
    }

    let connectHost = quick ? quick.host : entry!.host;
    let connectPort = quick ? quick.port || 3389 : entry!.port || 3389;
    let tunnelId: string | null = null;

    if (entry?.config.sshTunnelEntryId) {
      this.emitToWindow(ownerWindow, { tabId, event: 'connecting' });
      tunnelId = `rdp-tun-${tabId}`;
      const tun = await this.sshManager.openLocalTunnel(tunnelId, entry.config.sshTunnelEntryId, connectHost, connectPort);
      connectHost = tun.localHost;
      connectPort = tun.localPort;
    }

    const exePath = this.resolveRdpHostExe();
    const parentHwnd = this.getWindowHwndString(ownerWindow);

    const proc = spawn(exePath, [], {
      windowsHide: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const session: ManagedRdpSession = {
      tabId,
      entryId,
      ownerWindow,
      proc,
      ready: false,
      pendingCommands: [],
      lastCssBounds: cssBounds,
      tunnelId,
    };
    this.sessions.set(tabId, session);

    const rl = readline.createInterface({ input: proc.stdout });
    rl.on('line', (line) => {
      if (!line.trim()) return;
      try {
        const msg = JSON.parse(line) as Record<string, unknown>;
        const evt = String(msg.event || '');
        if (evt === 'ready') {
          session.ready = true;
          const queued = session.pendingCommands.splice(0);
          for (const c of queued) {
            this.sendCommand(session, c);
          }
        }
        if (evt === 'screenshot') {
          const reqId = String(msg.reqId || '');
          const waiter = this.screenshotWaiters.get(reqId);
          if (waiter) {
            this.screenshotWaiters.delete(reqId);
            waiter({
              pngBase64: typeof msg.pngBase64 === 'string' ? msg.pngBase64 : undefined,
              error: typeof msg.error === 'string' ? msg.error : undefined,
            });
          }
          return;
        }
        this.emitToWindow(ownerWindow, {
          tabId,
          event: evt,
          reason: typeof msg.reason === 'string' ? msg.reason : undefined,
          code: typeof msg.code === 'number' ? msg.code : undefined,
          message: typeof msg.message === 'string' ? msg.message : undefined,
          width: typeof msg.width === 'number' ? msg.width : undefined,
          height: typeof msg.height === 'number' ? msg.height : undefined,
        });
      } catch {
        // ignore
      }
    });

    proc.stderr.on('data', (chunk) => {
      const text = chunk.toString('utf8').trim();
      if (text) {
        this.emitToWindow(ownerWindow, { tabId, event: 'error', message: text });
      }
    });

    proc.on('exit', () => {
      if (this.sessions.get(tabId) === session) {
        this.sessions.delete(tabId);
        if (session.tunnelId) this.sshManager.closeTunnel(session.tunnelId);
        this.emitToWindow(ownerWindow, { tabId, event: 'closed' });
      }
    });

    const phys = this.toPhysicalScreenBounds(ownerWindow, cssBounds);
    this.sendCommand(session, {
      cmd: 'attach',
      parentHwnd,
      x: phys.x,
      y: phys.y,
      width: phys.width,
      height: phys.height,
      visible: phys.visible,
      resizeRemote: entry ? entry.config.dynamicResize !== false : true,
    });

    this.sendCommand(session, {
      cmd: 'connect',
      host: connectHost,
      port: connectPort,
      username: creds.username,
      domain: creds.domain,
      password: creds.password,
      width: Math.max(320, phys.width),
      height: Math.max(240, phys.height),
      colorDepth: entry?.config.colorDepth || 32,
      smartSizing: entry ? entry.config.smartSizing !== false : true,
      redirectClipboard: entry ? entry.config.redirectClipboard !== false : true,
      redirectDrives: Boolean(entry?.config.redirectDrives),
      redirectAudio: entry ? entry.config.redirectAudio !== false : true,
      enableNla: entry ? entry.config.enableNla !== false : true,
      authLevel: entry?.config.authLevel ?? 0,
      gatewayEnabled: Boolean(entry?.config.gatewayEnabled),
      gatewayHost: entry?.config.gatewayHost || '',
      gatewayUsername: entry?.config.gatewayUsername || '',
      gatewayDomain: entry?.config.gatewayDomain || '',
      gatewayPassword: entry?.config.gatewayPassword || '',
    });

    if (entry) {
      this.vault.markEntryConnected(entryId);
    }
  }

  updateBounds(tabId: string, cssBounds: RdpBounds): void {
    const session = this.sessions.get(tabId);
    if (!session || session.ownerWindow.isDestroyed()) return;
    session.lastCssBounds = cssBounds;
    const phys = this.toPhysicalScreenBounds(session.ownerWindow, cssBounds);
    this.sendCommand(session, {
      cmd: 'bounds',
      x: phys.x,
      y: phys.y,
      width: phys.width,
      height: phys.height,
      visible: phys.visible,
      resizeRemote: phys.resizeRemote !== false,
    });
  }

  setOverlaysActive(windowId: number, active: boolean): void {
    this.overlaysByWindow.set(windowId, active);
    this.syncWindowVisibility(windowId);
  }

  focusSession(tabId: string): void {
    const session = this.sessions.get(tabId);
    if (!session || session.ownerWindow.isDestroyed()) return;
    if (this.overlaysByWindow.get(session.ownerWindow.id)) return;
    this.sendCommand(session, { cmd: 'focus' });
  }

  setFullscreen(tabId: string, fullscreen: boolean): void {
    const session = this.sessions.get(tabId);
    if (!session) return;
    this.sendCommand(session, { cmd: 'fullscreen', fullscreen });
  }

  sendKeys(tabId: string, combo: string): void {
    const session = this.sessions.get(tabId);
    if (!session) return;
    this.sendCommand(session, { cmd: 'sendKeys', combo });
  }

  setResolution(tabId: string, width: number, height: number): void {
    const session = this.sessions.get(tabId);
    if (!session) return;
    this.sendCommand(session, { cmd: 'setResolution', width, height });
  }

  async captureScreenshot(tabId: string, saveFile = false): Promise<{ copied: boolean; savedPath?: string }> {
    const session = this.sessions.get(tabId);
    if (!session) throw new Error('RDP 会话未连接');
    const reqId = crypto.randomUUID();
    const res = await new Promise<{ pngBase64?: string; error?: string }>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.screenshotWaiters.delete(reqId);
        reject(new Error('截图超时'));
      }, 6000);
      this.screenshotWaiters.set(reqId, (payload) => {
        clearTimeout(timer);
        resolve(payload);
      });
      this.sendCommand(session, { cmd: 'screenshot', reqId });
    });

    if (res.error || !res.pngBase64) {
      throw new Error(res.error || '未能获取远程桌面截图');
    }

    const buf = Buffer.from(res.pngBase64, 'base64');
    clipboard.writeImage(nativeImage.createFromBuffer(buf));

    let savedPath: string | undefined;
    if (saveFile) {
      const saveRes = await dialog.showSaveDialog(session.ownerWindow, {
        title: '保存远程桌面截图',
        defaultPath: `rdp-screenshot-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`,
        filters: [{ name: 'PNG 图片', extensions: ['png'] }],
      });
      if (!saveRes.canceled && saveRes.filePath) {
        fs.writeFileSync(saveRes.filePath, buf);
        savedPath = saveRes.filePath;
      }
    }

    return { copied: true, savedPath };
  }

  closeSession(tabId: string): void {
    const session = this.sessions.get(tabId);
    if (!session) return;
    this.sessions.delete(tabId);
    if (session.tunnelId) {
      this.sshManager.closeTunnel(session.tunnelId);
    }
    try {
      this.sendCommand(session, { cmd: 'exit' });
    } catch {
      // ignore
    }
    setTimeout(() => {
      try {
        if (!session.proc.killed) session.proc.kill();
      } catch {
        // ignore
      }
    }, 600);
  }

  closeByWindow(windowId: number): void {
    for (const [tabId, s] of Array.from(this.sessions.entries())) {
      if (s.ownerWindow.isDestroyed() || s.ownerWindow.id === windowId) {
        this.closeSession(tabId);
      }
    }
  }

  closeAll(): void {
    for (const tabId of Array.from(this.sessions.keys())) {
      this.closeSession(tabId);
    }
  }

  launchExternalMstsc(entryId: string): void {
    const entry = this.vault.getEntry(entryId);
    if (!entry) throw new Error('会话不存在');
    const creds = this.vault.resolveEntryCredentials(entryId);
    const fullUser = creds.domain ? `${creds.domain}\\${creds.username}` : creds.username;
    const lines = [
      `full address:s:${entry.host}:${entry.port || 3389}`,
      fullUser ? `username:s:${fullUser}` : '',
      'screen mode id:i:2',
      `redirectclipboard:i:${entry.config.redirectClipboard !== false ? 1 : 0}`,
      `drivestoredirect:s:${entry.config.redirectDrives ? '*' : ''}`,
      'smart sizing:i:1',
      'prompt for credentials:i:0',
      `authentication level:i:${entry.config.authLevel ?? 0}`,
      entry.config.gatewayEnabled && entry.config.gatewayHost ? `gatewayhostname:s:${entry.config.gatewayHost}` : '',
      entry.config.gatewayEnabled && entry.config.gatewayHost ? 'gatewayusagemethod:i:1' : '',
    ].filter(Boolean);

    const tmpFile = path.join(os.tmpdir(), `deskvault-${entry.id}.rdp`);
    fs.writeFileSync(tmpFile, lines.join('\r\n'), 'utf8');
    spawn('mstsc.exe', [tmpFile], { detached: true, stdio: 'ignore' }).unref();
    this.vault.markEntryConnected(entryId);
  }
}
