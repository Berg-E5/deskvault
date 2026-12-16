import { BrowserWindow } from 'electron';
import net from 'net';
import { QuickConnectRequest } from '../../shared/types';
import { VaultService } from './vault';

const IAC = 255;
const DONT = 254;
const DO = 253;
const WONT = 252;
const WILL = 251;
const SB = 250;
const SE = 240;
const OPT_NAWS = 31;
const OPT_SGA = 3;
const OPT_ECHO = 1;

interface ManagedTelnet {
  tabId: string;
  webContentsId: number;
  socket: net.Socket;
  cols: number;
  rows: number;
}

export class TelnetManager {
  private sessions = new Map<string, ManagedTelnet>();

  constructor(private readonly vault: VaultService) {}

  private sendToWindow(webContentsId: number, channel: string, payload: unknown): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && win.webContents.id === webContentsId) {
        win.webContents.send(channel, payload);
        return;
      }
    }
  }

  private sendNaws(socket: net.Socket, cols: number, rows: number): void {
    if (socket.destroyed) return;
    const buf = Buffer.from([
      IAC,
      SB,
      OPT_NAWS,
      (cols >> 8) & 0xff,
      cols & 0xff,
      (rows >> 8) & 0xff,
      rows & 0xff,
      IAC,
      SE,
    ]);
    socket.write(buf);
  }

  open(
    tabId: string,
    entryId: string,
    cols: number,
    rows: number,
    webContentsId: number,
    quick?: QuickConnectRequest,
  ): void {
    this.close(tabId);
    const entry = quick ? null : this.vault.getEntry(entryId);
    if (!quick && !entry) throw new Error('会话不存在');
    const host = quick ? quick.host : entry!.host;
    const port = quick ? quick.port || 23 : entry!.port || 23;

    this.sendToWindow(webContentsId, 'telnet:status', {
      tabId,
      status: 'connecting',
      message: `正在连接 ${entry ? entry.name : 'Telnet 主机'}...`,
    });

    const socket = net.createConnection({ host, port });
    socket.setNoDelay(true);
    const session: ManagedTelnet = { tabId, webContentsId, socket, cols, rows };
    this.sessions.set(tabId, session);

    socket.on('connect', () => {
      if (entry) this.vault.markEntryConnected(entryId);
      this.sendToWindow(webContentsId, 'telnet:status', { tabId, status: 'connected' });
    });

    socket.on('data', (chunk: Buffer) => {
      const clean: number[] = [];
      for (let i = 0; i < chunk.length; i++) {
        if (chunk[i] === IAC && i + 1 < chunk.length) {
          const cmd = chunk[i + 1];
          if (cmd === IAC) {
            clean.push(IAC);
            i += 1;
          } else if ((cmd === DO || cmd === DONT || cmd === WILL || cmd === WONT) && i + 2 < chunk.length) {
            const opt = chunk[i + 2];
            if (cmd === DO) {
              if (opt === OPT_NAWS) {
                socket.write(Buffer.from([IAC, WILL, OPT_NAWS]));
                this.sendNaws(socket, session.cols, session.rows);
              } else if (opt === OPT_SGA) {
                socket.write(Buffer.from([IAC, WILL, OPT_SGA]));
              } else {
                socket.write(Buffer.from([IAC, WONT, opt]));
              }
            } else if (cmd === WILL) {
              if (opt === OPT_ECHO || opt === OPT_SGA) {
                socket.write(Buffer.from([IAC, DO, opt]));
              } else {
                socket.write(Buffer.from([IAC, DONT, opt]));
              }
            }
            i += 2;
          } else if (cmd === SB) {
            // Skip subnegotiation until IAC SE
            let j = i + 2;
            while (j + 1 < chunk.length && !(chunk[j] === IAC && chunk[j + 1] === SE)) {
              j++;
            }
            i = j + 1;
          } else {
            i += 1;
          }
        } else {
          clean.push(chunk[i]);
        }
      }
      if (clean.length > 0) {
        this.sendToWindow(webContentsId, 'telnet:data', { tabId, data: Buffer.from(clean).toString('utf8') });
      }
    });

    socket.on('error', (err) => {
      this.sendToWindow(webContentsId, 'telnet:status', { tabId, status: 'error', message: err.message });
    });

    socket.on('close', () => {
      if (this.sessions.get(tabId) === session) {
        this.sessions.delete(tabId);
        this.sendToWindow(webContentsId, 'telnet:status', { tabId, status: 'disconnected', message: 'Telnet 连接已关闭' });
      }
    });
  }

  write(tabId: string, data: string): void {
    const s = this.sessions.get(tabId);
    if (s && !s.socket.destroyed) {
      s.socket.write(data, 'utf8');
    }
  }

  resize(tabId: string, cols: number, rows: number): void {
    const s = this.sessions.get(tabId);
    if (!s) return;
    s.cols = cols;
    s.rows = rows;
    this.sendNaws(s.socket, cols, rows);
  }

  close(tabId: string): void {
    const s = this.sessions.get(tabId);
    if (!s) return;
    this.sessions.delete(tabId);
    try {
      s.socket.destroy();
    } catch {
      // ignore
    }
  }

  closeAll(): void {
    for (const id of Array.from(this.sessions.keys())) {
      this.close(id);
    }
  }
}
