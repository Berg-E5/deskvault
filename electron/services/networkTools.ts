import { execFile } from 'child_process';
import net from 'net';
import os from 'os';
import { DiscoveredHost, ProtocolType } from '../../shared/types';

export function pingOnce(host: string): Promise<{ alive: boolean; latencyMs: number | null; raw: string }> {
  return new Promise((resolve) => {
    const clean = host.trim();
    if (!clean) {
      resolve({ alive: false, latencyMs: null, raw: '请输入主机地址' });
      return;
    }
    execFile('ping.exe', ['-n', '1', '-w', '1500', clean], { windowsHide: true }, (err, stdout) => {
      const text = (stdout || '').trim();
      if (err) {
        resolve({ alive: false, latencyMs: null, raw: text || '请求超时' });
        return;
      }
      const m = text.match(/(?:time|时间)[=<]\s*(\d+)\s*ms/i);
      const latency = m ? Number(m[1]) : 1;
      resolve({ alive: true, latencyMs: Number.isFinite(latency) ? latency : 1, raw: text });
    });
  });
}

export function runTraceroute(host: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const clean = host.trim();
    if (!clean) {
      reject(new Error('请输入目标主机或 IP'));
      return;
    }
    execFile(
      'tracert.exe',
      ['-d', '-h', '20', '-w', '800', clean],
      { windowsHide: true, timeout: 25000 },
      (_err, stdout, stderr) => {
        const out = `${stdout || ''}\n${stderr || ''}`
          .split(/\r?\n/)
          .map((l) => l.trimEnd())
          .filter(Boolean);
        resolve(out);
      },
    );
  });
}

export function detectLocalSubnetPrefix(): string {
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    for (const info of list || []) {
      if (info.family === 'IPv4' && !info.internal) {
        const parts = info.address.split('.');
        if (parts.length === 4) {
          return `${parts[0]}.${parts[1]}.${parts[2]}`;
        }
      }
    }
  }
  return '192.168.1';
}

function probePort(ip: string, port: number, timeoutMs = 450): Promise<number | null> {
  return new Promise((resolve) => {
    const start = Date.now();
    const sock = new net.Socket();
    let done = false;
    const finish = (latency: number | null) => {
      if (done) return;
      done = true;
      try {
        sock.destroy();
      } catch {
        // ignore
      }
      resolve(latency);
    };
    sock.setTimeout(timeoutMs);
    sock.once('connect', () => finish(Date.now() - start));
    sock.once('timeout', () => finish(null));
    sock.once('error', () => finish(null));
    sock.connect(port, ip);
  });
}

export async function scanLanSubnet(prefixInput?: string): Promise<DiscoveredHost[]> {
  const raw = (prefixInput || detectLocalSubnetPrefix()).trim().replace(/\.$/, '');
  const parts = raw.split('.');
  if (parts.length < 3) {
    throw new Error('网段前缀格式应类似 192.168.1');
  }
  const prefix = `${parts[0]}.${parts[1]}.${parts[2]}`;
  const targetPorts: Array<{ port: number; protocol: ProtocolType }> = [
    { port: 3389, protocol: 'rdp' },
    { port: 22, protocol: 'ssh' },
    { port: 5900, protocol: 'vnc' },
    { port: 23, protocol: 'telnet' },
  ];

  const ips = Array.from({ length: 254 }, (_, i) => `${prefix}.${i + 1}`);
  const found: DiscoveredHost[] = [];
  let cursor = 0;

  async function worker() {
    while (cursor < ips.length) {
      const ip = ips[cursor++];
      const results = await Promise.all(
        targetPorts.map(async (tp) => ({
          ...tp,
          latency: await probePort(ip, tp.port, 420),
        })),
      );
      const open = results.filter((r) => r.latency !== null);
      if (open.length > 0) {
        const minLat = Math.min(...open.map((o) => o.latency || 1));
        found.push({
          ip,
          openPorts: open.map((o) => ({ port: o.port, protocol: o.protocol })),
          latencyMs: minLat,
        });
      }
    }
  }

  const concurrency = 42;
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  found.sort((a, b) => Number(a.ip.split('.')[3]) - Number(b.ip.split('.')[3]));
  return found;
}
