import { Client } from 'ssh2';
import {
  ServerDiskMetric,
  ServerMonitorSnapshot,
  ServerPortItem,
  ServerProcessItem,
} from '../../shared/types';

interface PrevCounters {
  cpuTotal: number;
  cpuIdle: number;
  netRx: number;
  netTx: number;
  timestamp: number;
}

const MONITOR_SCRIPT = `
echo "===HOST==="
hostname 2>/dev/null || echo unknown
echo "===OS==="
(grep -m1 PRETTY_NAME /etc/os-release 2>/dev/null | cut -d= -f2 | tr -d '"') || uname -sr
echo "===UPTIME==="
cat /proc/uptime 2>/dev/null | awk '{print $1}'
echo "===LOAD==="
cat /proc/loadavg 2>/dev/null | awk '{print $1,$2,$3}'
echo "===CORES==="
nproc 2>/dev/null || grep -c ^processor /proc/cpuinfo 2>/dev/null || echo 1
echo "===CPU==="
head -n1 /proc/stat 2>/dev/null
echo "===MEM==="
awk '/^(MemTotal|MemAvailable|MemFree|Buffers|Cached|SwapTotal|SwapFree):/ {print $1,$2}' /proc/meminfo 2>/dev/null
echo "===NET==="
awk 'NR>2 && $1 !~ /^lo:/ {gsub(":","",$1); rx+=$2; tx+=$10} END {printf "%.0f %.0f\\n", rx, tx}' /proc/net/dev 2>/dev/null
echo "===DISK==="
df -Pk -x tmpfs -x devtmpfs -x squashfs -x overlay 2>/dev/null | awk 'NR>1 && $2>0 {print $1,$2,$3,$4,$5,$6}'
echo "===PROC==="
ps -eo pid,user,%cpu,%mem,comm --sort=-%cpu 2>/dev/null | head -n 16 | tail -n +2
echo "===PORTS==="
(ss -tulnp 2>/dev/null || netstat -tulnp 2>/dev/null) | awk 'NR>1 && ($1 ~ /tcp|udp/) {print $1,$5,$7}' | head -n 20
`;

function formatUptime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '-';
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  if (days > 0) return `${days}天 ${hours}时${mins}分`;
  if (hours > 0) return `${hours}时 ${mins}分`;
  return `${mins}分钟`;
}

export function execSshCommand(client: Client, cmd: string, timeoutMs = 6000): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('SSH 命令超时'));
      }
    }, timeoutMs);

    client.exec(cmd, (err, stream) => {
      if (err) {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(err);
        }
        return;
      }
      const chunks: Buffer[] = [];
      stream.on('data', (d: Buffer) => chunks.push(Buffer.isBuffer(d) ? d : Buffer.from(d)));
      stream.stderr.on('data', () => {});
      stream.on('close', () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          resolve(Buffer.concat(chunks).toString('utf8'));
        }
      });
    });
  });
}

export class ServerMonitorCollector {
  private prevByTab = new Map<string, PrevCounters>();

  clearTab(tabId: string): void {
    this.prevByTab.delete(tabId);
  }

  async collect(tabId: string, client: Client): Promise<ServerMonitorSnapshot> {
    const raw = await execSshCommand(client, MONITOR_SCRIPT, 7000);
    const now = Date.now();
    const sections = new Map<string, string[]>();
    let current = '';
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^===([A-Z]+)===$/);
      if (m) {
        current = m[1];
        sections.set(current, []);
      } else if (current && line.trim() !== '') {
        sections.get(current)!.push(line.trim());
      }
    }

    const hostname = sections.get('HOST')?.[0] || '';
    const os = sections.get('OS')?.[0] || 'Linux';
    const uptimeSec = Number(sections.get('UPTIME')?.[0] || 0);
    const loadParts = (sections.get('LOAD')?.[0] || '0 0 0').split(/\s+/).map(Number);
    const loadAvg: [number, number, number] = [
      Number.isFinite(loadParts[0]) ? loadParts[0] : 0,
      Number.isFinite(loadParts[1]) ? loadParts[1] : 0,
      Number.isFinite(loadParts[2]) ? loadParts[2] : 0,
    ];
    const cpuCores = Math.max(1, Number(sections.get('CORES')?.[0] || 1));

    // CPU calculation from /proc/stat delta
    const cpuLine = sections.get('CPU')?.[0] || '';
    const cpuNums = cpuLine
      .replace(/^cpu\s+/, '')
      .split(/\s+/)
      .map(Number)
      .filter((n) => Number.isFinite(n));
    const cpuIdle = (cpuNums[3] || 0) + (cpuNums[4] || 0);
    const cpuTotal = cpuNums.reduce((a, b) => a + b, 0);

    // Network counters
    const netParts = (sections.get('NET')?.[0] || '0 0').split(/\s+/).map(Number);
    const netRx = Number.isFinite(netParts[0]) ? netParts[0] : 0;
    const netTx = Number.isFinite(netParts[1]) ? netParts[1] : 0;

    const prev = this.prevByTab.get(tabId);
    let cpuPercent = 0;
    let netRxBytesPerSec = 0;
    let netTxBytesPerSec = 0;

    if (prev) {
      const dtSec = Math.max(0.2, (now - prev.timestamp) / 1000);
      const dTotal = cpuTotal - prev.cpuTotal;
      const dIdle = cpuIdle - prev.cpuIdle;
      if (dTotal > 0) {
        cpuPercent = Math.max(0, Math.min(100, ((dTotal - dIdle) / dTotal) * 100));
      }
      if (netRx >= prev.netRx) netRxBytesPerSec = Math.round((netRx - prev.netRx) / dtSec);
      if (netTx >= prev.netTx) netTxBytesPerSec = Math.round((netTx - prev.netTx) / dtSec);
    }

    this.prevByTab.set(tabId, { cpuTotal, cpuIdle, netRx, netTx, timestamp: now });

    // Memory
    const memMap = new Map<string, number>();
    for (const line of sections.get('MEM') || []) {
      const [k, v] = line.split(/\s+/);
      if (k && v) memMap.set(k.replace(':', ''), Number(v));
    }
    const memTotalKB = memMap.get('MemTotal') || 0;
    const memAvailKB =
      memMap.get('MemAvailable') ??
      (memMap.get('MemFree') || 0) + (memMap.get('Buffers') || 0) + (memMap.get('Cached') || 0);
    const memUsedKB = Math.max(0, memTotalKB - memAvailKB);
    const memTotalMB = Math.round(memTotalKB / 1024);
    const memUsedMB = Math.round(memUsedKB / 1024);
    const memPercent = memTotalKB > 0 ? Math.round((memUsedKB / memTotalKB) * 1000) / 10 : 0;

    const swapTotalKB = memMap.get('SwapTotal') || 0;
    const swapFreeKB = memMap.get('SwapFree') || 0;
    const swapTotalMB = Math.round(swapTotalKB / 1024);
    const swapUsedMB = Math.round(Math.max(0, swapTotalKB - swapFreeKB) / 1024);

    // Disks
    const seenMounts = new Set<string>();
    const disks: ServerDiskMetric[] = [];
    for (const line of sections.get('DISK') || []) {
      const p = line.split(/\s+/);
      if (p.length < 6) continue;
      const mount = p.slice(5).join(' ');
      if (seenMounts.has(mount)) continue;
      seenMounts.add(mount);
      disks.push({
        filesystem: p[0],
        sizeKB: Number(p[1]) || 0,
        usedKB: Number(p[2]) || 0,
        availKB: Number(p[3]) || 0,
        usePercent: Number(String(p[4]).replace('%', '')) || 0,
        mount,
      });
    }

    // Top processes
    const processes: ServerProcessItem[] = [];
    for (const line of sections.get('PROC') || []) {
      const p = line.split(/\s+/);
      if (p.length < 5) continue;
      const pid = Number(p[0]);
      if (!Number.isFinite(pid)) continue;
      processes.push({
        pid,
        user: p[1],
        cpu: Number(p[2]) || 0,
        mem: Number(p[3]) || 0,
        command: p.slice(4).join(' '),
      });
    }

    // Listening ports
    const ports: ServerPortItem[] = [];
    for (const line of sections.get('PORTS') || []) {
      const p = line.split(/\s+/);
      if (p.length < 2) continue;
      const procMatch = (p.slice(2).join(' ') || '').match(/"([^"]+)"/);
      ports.push({
        proto: p[0],
        localAddress: p[1],
        process: procMatch ? procMatch[1] : p.slice(2).join(' '),
      });
    }

    return {
      timestamp: now,
      hostname,
      os,
      uptimeText: formatUptime(uptimeSec),
      loadAvg,
      cpuCores,
      cpuPercent: Math.round(cpuPercent * 10) / 10,
      memTotalMB,
      memUsedMB,
      memPercent,
      swapTotalMB,
      swapUsedMB,
      netRxBytesPerSec,
      netTxBytesPerSec,
      disks,
      processes,
      ports,
    };
  }
}
