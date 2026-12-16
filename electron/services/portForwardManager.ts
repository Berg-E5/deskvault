import net from 'net';
import { Client } from 'ssh2';
import { PortForwardRule, PortForwardRuntimeStatus } from '../../shared/types';
import { SshManager } from './sshManager';
import { VaultService } from './vault';

interface RunningForward {
  rule: PortForwardRule;
  client: Client;
  jumpClients: Client[];
  server?: net.Server;
  activeConnections: number;
  state: PortForwardRuntimeStatus['state'];
  error?: string;
}

export class PortForwardManager {
  private running = new Map<string, RunningForward>();

  constructor(
    private readonly vault: VaultService,
    private readonly sshManager: SshManager,
  ) {}

  getAllStatuses(): PortForwardRuntimeStatus[] {
    const rules = this.vault.listPortForwards();
    return rules.map((r) => {
      const run = this.running.get(r.id);
      if (!run) {
        return { ruleId: r.id, state: 'stopped', activeConnections: 0 };
      }
      return {
        ruleId: r.id,
        state: run.state,
        activeConnections: run.activeConnections,
        error: run.error,
      };
    });
  }

  async startRule(ruleId: string): Promise<PortForwardRuntimeStatus> {
    this.stopRule(ruleId);
    const rule = this.vault.listPortForwards().find((r) => r.id === ruleId);
    if (!rule) throw new Error('转发规则不存在');

    const { client, jumpClients } = await this.sshManager.connectEntryClient(rule.sshEntryId);
    const entry: RunningForward = {
      rule,
      client,
      jumpClients,
      activeConnections: 0,
      state: 'running',
    };
    this.running.set(ruleId, entry);

    client.on('error', (err) => {
      entry.state = 'error';
      entry.error = err.message;
    });
    client.on('close', () => {
      if (this.running.get(ruleId) === entry) {
        this.stopRule(ruleId);
      }
    });

    try {
      if (rule.type === 'local') {
        await this.setupLocalForward(entry);
      } else if (rule.type === 'remote') {
        await this.setupRemoteForward(entry);
      } else {
        await this.setupDynamicSocks5(entry);
      }
      return { ruleId, state: 'running', activeConnections: 0 };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.stopRule(ruleId);
      throw new Error(msg);
    }
  }

  private async setupLocalForward(entry: RunningForward): Promise<void> {
    const { rule, client } = entry;
    const server = net.createServer((localSock) => {
      entry.activeConnections++;
      let closed = false;
      const dec = () => {
        if (!closed) {
          closed = true;
          entry.activeConnections = Math.max(0, entry.activeConnections - 1);
        }
      };

      client.forwardOut(rule.bindHost || '127.0.0.1', rule.bindPort, rule.targetHost, rule.targetPort, (err, stream) => {
        if (err) {
          localSock.destroy();
          dec();
          return;
        }
        localSock.pipe(stream).pipe(localSock);
        localSock.on('close', () => {
          stream.end();
          dec();
        });
        localSock.on('error', () => {
          stream.end();
          dec();
        });
        stream.on('close', () => {
          localSock.destroy();
          dec();
        });
        stream.on('error', () => {
          localSock.destroy();
          dec();
        });
      });
    });

    await new Promise<void>((resolve, reject) => {
      server.once('listening', () => resolve());
      server.once('error', reject);
      server.listen(rule.bindPort, rule.bindHost || '127.0.0.1');
    });
    entry.server = server;
  }

  private async setupRemoteForward(entry: RunningForward): Promise<void> {
    const { rule, client } = entry;
    await new Promise<void>((resolve, reject) => {
      client.forwardIn(rule.bindHost || '127.0.0.1', rule.bindPort, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });

    client.on('tcp connection', (_info, accept) => {
      const stream = accept();
      entry.activeConnections++;
      let closed = false;
      const dec = () => {
        if (!closed) {
          closed = true;
          entry.activeConnections = Math.max(0, entry.activeConnections - 1);
        }
      };
      const localSock = net.createConnection({ host: rule.targetHost || '127.0.0.1', port: rule.targetPort });
      stream.pipe(localSock).pipe(stream);
      stream.on('close', () => {
        localSock.destroy();
        dec();
      });
      localSock.on('close', () => {
        stream.end();
        dec();
      });
      localSock.on('error', () => {
        stream.end();
        dec();
      });
    });
  }

  private async setupDynamicSocks5(entry: RunningForward): Promise<void> {
    const { rule, client } = entry;
    const server = net.createServer((sock) => {
      entry.activeConnections++;
      let closed = false;
      const dec = () => {
        if (!closed) {
          closed = true;
          entry.activeConnections = Math.max(0, entry.activeConnections - 1);
        }
      };
      sock.on('close', dec);
      sock.on('error', dec);

      let stage = 0; // 0=greeting, 1=request, 2=streaming
      let pending = Buffer.alloc(0);

      const onData = (chunk: Buffer) => {
        pending = Buffer.concat([pending, chunk]);
        if (stage === 0) {
          if (pending.length < 2) return;
          const ver = pending[0];
          const nMethods = pending[1];
          if (ver !== 5) {
            sock.destroy();
            return;
          }
          if (pending.length < 2 + nMethods) return;
          pending = pending.subarray(2 + nMethods);
          stage = 1;
          sock.write(Buffer.from([0x05, 0x00])); // No auth required
        }
        if (stage === 1) {
          if (pending.length < 4) return;
          const ver = pending[0];
          const cmd = pending[1];
          const atyp = pending[3];
          if (ver !== 5 || cmd !== 1) {
            sock.end(Buffer.from([0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
            return;
          }
          let dstHost = '';
          let offset = 4;
          if (atyp === 1) {
            if (pending.length < 4 + 4 + 2) return;
            dstHost = `${pending[4]}.${pending[5]}.${pending[6]}.${pending[7]}`;
            offset = 8;
          } else if (atyp === 3) {
            if (pending.length < 5) return;
            const len = pending[4];
            if (pending.length < 5 + len + 2) return;
            dstHost = pending.subarray(5, 5 + len).toString('utf8');
            offset = 5 + len;
          } else if (atyp === 4) {
            if (pending.length < 4 + 16 + 2) return;
            const parts: string[] = [];
            for (let i = 0; i < 16; i += 2) {
              parts.push(pending.readUInt16BE(4 + i).toString(16));
            }
            dstHost = parts.join(':');
            offset = 20;
          } else {
            sock.end(Buffer.from([0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
            return;
          }
          const dstPort = pending.readUInt16BE(offset);
          const rest = pending.subarray(offset + 2);
          stage = 2;
          sock.removeListener('data', onData);

          client.forwardOut(rule.bindHost || '127.0.0.1', rule.bindPort, dstHost, dstPort, (err, stream) => {
            if (err) {
              sock.end(Buffer.from([0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
              return;
            }
            sock.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
            if (rest.length > 0) stream.write(rest);
            sock.pipe(stream).pipe(sock);
            stream.on('close', () => sock.destroy());
            stream.on('error', () => sock.destroy());
          });
        }
      };

      sock.on('data', onData);
    });

    await new Promise<void>((resolve, reject) => {
      server.once('listening', () => resolve());
      server.once('error', reject);
      server.listen(rule.bindPort, rule.bindHost || '127.0.0.1');
    });
    entry.server = server;
  }

  stopRule(ruleId: string): void {
    const run = this.running.get(ruleId);
    if (!run) return;
    this.running.delete(ruleId);
    try {
      run.server?.close();
    } catch {
      // ignore
    }
    try {
      run.client.end();
    } catch {
      // ignore
    }
    for (const jc of run.jumpClients) {
      try {
        jc.end();
      } catch {
        // ignore
      }
    }
  }

  stopAll(): void {
    for (const id of Array.from(this.running.keys())) {
      this.stopRule(id);
    }
  }
}
