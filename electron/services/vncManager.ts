import crypto from 'crypto';
import net from 'net';
import { WebSocketServer } from 'ws';
import { QuickConnectRequest } from '../../shared/types';
import { SshManager } from './sshManager';
import { VaultService } from './vault';
import { sendWakeOnLan } from './wol';

interface VncBridgeSession {
  tabId: string;
  wss: WebSocketServer;
  token: string;
  port: number;
  sockets: Set<net.Socket>;
  tunnelId: string | null;
}

export class VncManager {
  private sessions = new Map<string, VncBridgeSession>();

  constructor(
    private readonly vault: VaultService,
    private readonly sshManager: SshManager,
  ) {}

  async startBridge(
    tabId: string,
    entryId: string,
    quick?: QuickConnectRequest,
  ): Promise<{ wsUrl: string; password: string }> {
    this.closeBridge(tabId);

    const entry = quick ? null : this.vault.getEntry(entryId);
    if (!quick && !entry) throw new Error('会话不存在');
    const creds = quick
      ? { password: quick.password || '' }
      : this.vault.resolveEntryCredentials(entryId);

    if (entry?.config.wolEnabled && entry.config.wolMac) {
      try {
        await sendWakeOnLan(entry.config.wolMac, entry.config.wolBroadcast);
      } catch {
        // ignore
      }
    }

    let targetHost = quick ? quick.host : entry!.host;
    let targetPort = quick ? quick.port || 5900 : entry!.port || 5900;
    let tunnelId: string | null = null;

    if (entry?.config.sshTunnelEntryId) {
      tunnelId = `vnc-tun-${tabId}`;
      const tun = await this.sshManager.openLocalTunnel(tunnelId, entry.config.sshTunnelEntryId, targetHost, targetPort);
      targetHost = tun.localHost;
      targetPort = tun.localPort;
    }

    const token = crypto.randomBytes(16).toString('hex');
    const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await new Promise<void>((resolve, reject) => {
      wss.once('listening', () => resolve());
      wss.once('error', (err) => reject(err));
    });

    const address = wss.address();
    if (!address || typeof address === 'string') {
      wss.close();
      if (tunnelId) this.sshManager.closeTunnel(tunnelId);
      throw new Error('无法启动 VNC 本地桥接服务');
    }

    const sockets = new Set<net.Socket>();
    const session: VncBridgeSession = {
      tabId,
      wss,
      token,
      port: address.port,
      sockets,
      tunnelId,
    };
    this.sessions.set(tabId, session);

    wss.on('connection', (ws, req) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.searchParams.get('token') !== token) {
        ws.close(1008, 'Unauthorized');
        return;
      }

      const tcp = net.createConnection({ host: targetHost, port: targetPort });
      sockets.add(tcp);
      tcp.setNoDelay(true);

      tcp.on('data', (chunk) => {
        if (ws.readyState === ws.OPEN) {
          ws.send(chunk);
        }
      });

      tcp.on('error', () => {
        try {
          ws.close(1011, 'TCP error');
        } catch {
          // ignore
        }
      });

      tcp.on('close', () => {
        sockets.delete(tcp);
        try {
          ws.close();
        } catch {
          // ignore
        }
      });

      ws.on('message', (data) => {
        if (!tcp.destroyed) {
          if (Buffer.isBuffer(data)) {
            tcp.write(data);
          } else if (data instanceof ArrayBuffer) {
            tcp.write(Buffer.from(data));
          } else if (Array.isArray(data)) {
            tcp.write(Buffer.concat(data));
          } else {
            tcp.write(String(data));
          }
        }
      });

      ws.on('close', () => {
        if (!tcp.destroyed) tcp.destroy();
      });
    });

    if (entry) {
      this.vault.markEntryConnected(entryId);
    }

    return {
      wsUrl: `ws://127.0.0.1:${address.port}/?token=${token}`,
      password: creds.password,
    };
  }

  closeBridge(tabId: string): void {
    const s = this.sessions.get(tabId);
    if (!s) return;
    this.sessions.delete(tabId);
    if (s.tunnelId) {
      this.sshManager.closeTunnel(s.tunnelId);
    }
    for (const sock of s.sockets) {
      try {
        sock.destroy();
      } catch {
        // ignore
      }
    }
    try {
      s.wss.close();
    } catch {
      // ignore
    }
  }

  closeAll(): void {
    for (const tabId of Array.from(this.sessions.keys())) {
      this.closeBridge(tabId);
    }
  }
}
