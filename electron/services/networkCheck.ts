import { execFile } from 'child_process';
import net from 'net';
import { CheckResult, SessionEntry } from '../../shared/types';

function extractHostAndPort(entry: SessionEntry): { host: string; port: number } {
  if (entry.protocol === 'web' && entry.url) {
    try {
      const u = new URL(entry.url.includes('://') ? entry.url : `https://${entry.url}`);
      const port = u.port ? Number(u.port) : u.protocol === 'http:' ? 80 : 443;
      return { host: u.hostname, port };
    } catch {
      // fallback to host/port
    }
  }
  return { host: entry.host.trim(), port: entry.port || 80 };
}

function checkTcp(host: string, port: number, timeoutMs = 2500): Promise<{ open: boolean; latencyMs: number | null; error?: string }> {
  return new Promise((resolve) => {
    if (!host) {
      resolve({ open: false, latencyMs: null, error: '未配置主机地址' });
      return;
    }
    const start = Date.now();
    const socket = new net.Socket();
    let done = false;

    const finish = (open: boolean, error?: string) => {
      if (done) return;
      done = true;
      const latencyMs = open ? Date.now() - start : null;
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      resolve({ open, latencyMs, error });
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false, '连接超时'));
    socket.once('error', (err) => finish(false, err.message));
    socket.connect(port, host);
  });
}

function checkPing(host: string): Promise<{ alive: boolean; latencyMs: number | null }> {
  return new Promise((resolve) => {
    if (!host) {
      resolve({ alive: false, latencyMs: null });
      return;
    }
    execFile('ping.exe', ['-n', '1', '-w', '1200', host], { windowsHide: true }, (err, stdout) => {
      if (err) {
        resolve({ alive: false, latencyMs: null });
        return;
      }
      const match = stdout.match(/(?:time|时间)[=<]\s*(\d+)\s*ms/i);
      const latency = match ? Number(match[1]) : 1;
      resolve({ alive: true, latencyMs: Number.isFinite(latency) ? latency : 1 });
    });
  });
}

export async function checkEntryConnectivity(entry: SessionEntry): Promise<CheckResult> {
  const { host, port } = extractHostAndPort(entry);
  const [tcp, ping] = await Promise.all([checkTcp(host, port), checkPing(host)]);
  return {
    entryId: entry.id,
    host,
    port,
    tcpOpen: tcp.open,
    tcpLatencyMs: tcp.latencyMs,
    pingAlive: ping.alive,
    pingLatencyMs: ping.latencyMs,
    error: tcp.error,
    checkedAt: Date.now(),
  };
}

export async function checkEntriesBatch(entries: SessionEntry[], concurrency = 6): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  let idx = 0;

  async function worker() {
    while (idx < entries.length) {
      const current = entries[idx++];
      if (!current) break;
      const res = await checkEntryConnectivity(current);
      results.push(res);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, entries.length) }, () => worker());
  await Promise.all(workers);
  return results;
}
