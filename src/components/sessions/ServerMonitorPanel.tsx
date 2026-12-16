import React, { useEffect, useState } from 'react';
import {
  Activity,
  Box,
  Cpu,
  FileText,
  HardDrive,
  ListTree,
  MemoryStick,
  Network,
  Play,
  RefreshCw,
  RotateCw,
  Skull,
  Square,
  Terminal,
  Wifi,
  X,
} from 'lucide-react';
import { DockerContainerItem, ServerMonitorSnapshot } from '../../../shared/types';

interface ServerMonitorPanelProps {
  tabId: string;
  connected: boolean;
  onRunInTerminal?: (cmd: string) => void;
}

function formatRate(bytesPerSec: number): string {
  if (bytesPerSec < 1024) return `${bytesPerSec} B/s`;
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  return `${(bytesPerSec / 1024 / 1024).toFixed(2)} MB/s`;
}

function formatGBFromMB(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)}G`;
  return `${mb}M`;
}

function formatGBFromKB(kb: number): string {
  const gb = kb / 1024 / 1024;
  if (gb >= 1) return `${gb.toFixed(1)}G`;
  return `${Math.round(kb / 1024)}M`;
}

const MiniSparkline: React.FC<{
  values: number[];
  max?: number;
  stroke: string;
  fill: string;
  values2?: number[];
  stroke2?: string;
}> = ({ values, max, stroke, fill, values2, stroke2 }) => {
  const w = 220;
  const h = 34;
  const allVals = values2 ? [...values, ...values2] : values;
  const ceiling = max ?? Math.max(10, ...allVals);

  const toPoints = (arr: number[]) => {
    if (arr.length === 0) return '';
    const step = arr.length > 1 ? w / (arr.length - 1) : w;
    return arr
      .map((v, i) => {
        const x = i * step;
        const y = h - Math.min(1, Math.max(0, v / ceiling)) * (h - 4) - 2;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const pts = toPoints(values);
  const pts2 = values2 ? toPoints(values2) : '';

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-8 overflow-visible">
      <line x1={0} y1={h / 2} x2={w} y2={h / 2} stroke="rgba(148,163,184,0.12)" strokeDasharray="3 3" />
      {pts && (
        <>
          <polygon points={`0,${h} ${pts} ${w},${h}`} fill={fill} />
          <polyline points={pts} fill="none" stroke={stroke} strokeWidth="1.6" strokeLinejoin="round" />
        </>
      )}
      {pts2 && stroke2 && (
        <polyline points={pts2} fill="none" stroke={stroke2} strokeWidth="1.4" strokeLinejoin="round" />
      )}
    </svg>
  );
};

export const ServerMonitorPanel: React.FC<ServerMonitorPanelProps> = ({ tabId, connected, onRunInTerminal }) => {
  const [subTab, setSubTab] = useState<'overview' | 'proc' | 'ports' | 'docker'>('overview');
  const [snap, setSnap] = useState<ServerMonitorSnapshot | null>(null);
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const [rxHistory, setRxHistory] = useState<number[]>([]);
  const [txHistory, setTxHistory] = useState<number[]>([]);
  const [err, setErr] = useState('');

  // Docker state
  const [dockerAvailable, setDockerAvailable] = useState<boolean | null>(null);
  const [containers, setContainers] = useState<DockerContainerItem[]>([]);
  const [dockerLoading, setDockerLoading] = useState(false);
  const [dockerErr, setDockerErr] = useState('');
  const [logsModal, setLogsModal] = useState<{ name: string; content: string } | null>(null);

  const fetchOnce = async () => {
    if (!connected) return;
    try {
      const data = await window.deskVault.ssh.monitor(tabId);
      setSnap(data);
      setErr('');
      setCpuHistory((prev) => [...prev.slice(-29), data.cpuPercent]);
      setRxHistory((prev) => [...prev.slice(-29), data.netRxBytesPerSec]);
      setTxHistory((prev) => [...prev.slice(-29), data.netTxBytesPerSec]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const fetchDocker = async () => {
    if (!connected) return;
    setDockerLoading(true);
    setDockerErr('');
    try {
      const res = await window.deskVault.ssh.dockerList(tabId);
      setDockerAvailable(res.available);
      setContainers(res.containers);
    } catch (e) {
      setDockerErr(e instanceof Error ? e.message : String(e));
    } finally {
      setDockerLoading(false);
    }
  };

  useEffect(() => {
    if (!connected) {
      setSnap(null);
      setCpuHistory([]);
      setRxHistory([]);
      setTxHistory([]);
      setContainers([]);
      setDockerAvailable(null);
      return;
    }
    let alive = true;
    let timer: number | undefined;

    const tick = async () => {
      if (!alive) return;
      await fetchOnce();
      if (alive) {
        timer = window.setTimeout(tick, 2500);
      }
    };
    tick();

    return () => {
      alive = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [tabId, connected]);

  useEffect(() => {
    if (connected && subTab === 'docker') {
      fetchDocker();
    }
  }, [connected, subTab]);

  const handleKillProc = async (pid: number, cmd: string) => {
    if (!window.confirm(`确认强制结束进程 PID ${pid} (${cmd})？`)) return;
    try {
      await window.deskVault.ssh.killProcess(tabId, pid);
      await fetchOnce();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const handleDockerAction = async (c: DockerContainerItem, action: 'start' | 'stop' | 'restart') => {
    setDockerLoading(true);
    try {
      await window.deskVault.ssh.dockerAction(tabId, c.id, action);
      await fetchDocker();
    } catch (e) {
      setDockerErr(e instanceof Error ? e.message : String(e));
    } finally {
      setDockerLoading(false);
    }
  };

  const handleDockerLogs = async (c: DockerContainerItem) => {
    setDockerLoading(true);
    try {
      const logs = await window.deskVault.ssh.dockerLogs(tabId, c.id, 250);
      setLogsModal({ name: c.name, content: logs || '（无日志输出）' });
    } catch (e) {
      setDockerErr(e instanceof Error ? e.message : String(e));
    } finally {
      setDockerLoading(false);
    }
  };

  return (
    <div className="w-64 shrink-0 border-r border-slate-800 bg-slate-900/95 text-slate-200 flex flex-col h-full text-[11px] select-none relative">
      {/* Sub-tab header */}
      <div className="h-8 px-1.5 border-b border-slate-800 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-0.5">
          {(
            [
              ['overview', '监控', Activity],
              ['proc', '进程', ListTree],
              ['ports', '端口', Wifi],
              ['docker', 'Docker', Box],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => setSubTab(id)}
              className={`px-1.5 py-0.5 rounded flex items-center gap-0.5 font-medium transition-colors ${
                subTab === id ? 'bg-sky-600/25 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3 h-3" />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <button
          onClick={() => (subTab === 'docker' ? fetchDocker() : fetchOnce())}
          title="立即刷新"
          className="p-1 rounded hover:bg-slate-800 text-slate-400"
        >
          <RefreshCw className={`w-3 h-3 ${dockerLoading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {!connected ? (
        <div className="flex-1 flex items-center justify-center p-4 text-center text-slate-500">
          等待 SSH 连接成功后自动采集实时监控...
        </div>
      ) : subTab === 'docker' ? (
        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {dockerErr && <div className="p-2 rounded bg-rose-500/15 text-rose-300 text-[10px]">{dockerErr}</div>}
          {dockerAvailable === false ? (
            <div className="py-10 text-center text-slate-500">当前主机未安装 Docker</div>
          ) : (
            <>
              {containers.map((c) => {
                const running = c.state === 'running';
                return (
                  <div
                    key={c.id}
                    className="p-2 rounded-lg border border-slate-800 bg-slate-950/70 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${running ? 'bg-emerald-400' : 'bg-slate-600'}`}
                        />
                        <span className="font-semibold text-slate-200 truncate" title={c.name}>
                          {c.name}
                        </span>
                      </div>
                      <span className="text-[9px] font-mono text-slate-500 shrink-0">{c.id.slice(0, 8)}</span>
                    </div>
                    <div className="text-[10px] text-slate-400 truncate font-mono" title={c.image}>
                      {c.image}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">{c.status}</div>
                    <div className="flex items-center gap-1 pt-0.5">
                      {!running ? (
                        <button
                          onClick={() => handleDockerAction(c, 'start')}
                          title="启动容器"
                          className="px-1.5 py-0.5 rounded bg-emerald-600/20 hover:bg-emerald-600/40 text-emerald-300 flex items-center gap-0.5"
                        >
                          <Play className="w-2.5 h-2.5" /> 启动
                        </button>
                      ) : (
                        <>
                          <button
                            onClick={() => handleDockerAction(c, 'stop')}
                            title="停止容器"
                            className="px-1.5 py-0.5 rounded bg-rose-600/20 hover:bg-rose-600/40 text-rose-300 flex items-center gap-0.5"
                          >
                            <Square className="w-2.5 h-2.5" /> 停
                          </button>
                          <button
                            onClick={() => handleDockerAction(c, 'restart')}
                            title="重启容器"
                            className="px-1.5 py-0.5 rounded bg-amber-600/20 hover:bg-amber-600/40 text-amber-300 flex items-center gap-0.5"
                          >
                            <RotateCw className="w-2.5 h-2.5" /> 重启
                          </button>
                          {onRunInTerminal && (
                            <button
                              onClick={() =>
                                onRunInTerminal(`docker exec -it ${c.name} /bin/sh -c "command -v bash >/dev/null && exec bash || exec sh"`)
                              }
                              title="进入容器交互终端"
                              className="px-1.5 py-0.5 rounded bg-sky-600/20 hover:bg-sky-600/40 text-sky-300 flex items-center gap-0.5"
                            >
                              <Terminal className="w-2.5 h-2.5" /> 终端
                            </button>
                          )}
                        </>
                      )}
                      <button
                        onClick={() => handleDockerLogs(c)}
                        title="查看最近 250 行日志"
                        className="ml-auto px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-0.5"
                      >
                        <FileText className="w-2.5 h-2.5" /> 日志
                      </button>
                    </div>
                  </div>
                );
              })}
              {!dockerLoading && containers.length === 0 && (
                <div className="py-10 text-center text-slate-500">当前没有 Docker 容器</div>
              )}
            </>
          )}
        </div>
      ) : !snap ? (
        <div className="flex-1 flex flex-col items-center justify-center p-4 text-center text-slate-400 gap-2">
          <RefreshCw className="w-4 h-4 animate-spin text-sky-400" />
          <span>正在采集服务器指标...</span>
          {err && <span className="text-rose-400 text-[10px]">{err}</span>}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5">
          {subTab === 'overview' && (
            <>
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sky-300 truncate">{snap.hostname || 'Linux'}</span>
                  <span className="text-[10px] text-slate-500 shrink-0">{snap.cpuCores} 核</span>
                </div>
                <div className="text-[10px] text-slate-400 truncate" title={snap.os}>
                  {snap.os}
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-500 pt-0.5">
                  <span>运行：{snap.uptimeText}</span>
                  <span>
                    负载：{snap.loadAvg[0].toFixed(2)} {snap.loadAvg[1].toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1 text-slate-300 font-medium">
                    <Cpu className="w-3 h-3 text-sky-400" /> CPU
                  </span>
                  <span
                    className={`font-mono font-bold ${
                      snap.cpuPercent > 85 ? 'text-rose-400' : snap.cpuPercent > 60 ? 'text-amber-400' : 'text-sky-400'
                    }`}
                  >
                    {snap.cpuPercent.toFixed(1)}%
                  </span>
                </div>
                <MiniSparkline values={cpuHistory} max={100} stroke="#38bdf8" fill="rgba(56,189,248,0.14)" />
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1 text-slate-300 font-medium">
                    <MemoryStick className="w-3 h-3 text-emerald-400" /> 内存
                  </span>
                  <span className="font-mono text-emerald-400 font-bold">{snap.memPercent.toFixed(1)}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      snap.memPercent > 85 ? 'bg-rose-500' : snap.memPercent > 70 ? 'bg-amber-500' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.min(100, snap.memPercent)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono">
                  <span>
                    {formatGBFromMB(snap.memUsedMB)} / {formatGBFromMB(snap.memTotalMB)}
                  </span>
                  {snap.swapTotalMB > 0 && (
                    <span className="text-slate-500">
                      Swap {formatGBFromMB(snap.swapUsedMB)}/{formatGBFromMB(snap.swapTotalMB)}
                    </span>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1 text-slate-300 font-medium">
                    <Network className="w-3 h-3 text-violet-400" /> 网络流量
                  </span>
                </div>
                <div className="flex items-center justify-between font-mono text-[10px]">
                  <span className="text-emerald-400">↓ {formatRate(snap.netRxBytesPerSec)}</span>
                  <span className="text-amber-400">↑ {formatRate(snap.netTxBytesPerSec)}</span>
                </div>
                <MiniSparkline
                  values={rxHistory}
                  values2={txHistory}
                  stroke="#34d399"
                  stroke2="#fbbf24"
                  fill="rgba(52,211,153,0.12)"
                />
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2 space-y-2">
                <div className="flex items-center gap-1 text-slate-300 font-medium">
                  <HardDrive className="w-3 h-3 text-amber-400" /> 硬盘空间
                </div>
                {snap.disks.map((d) => (
                  <div key={d.mount} className="space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-mono text-slate-300 truncate max-w-[125px]" title={d.mount}>
                        {d.mount}
                      </span>
                      <span className="font-mono text-slate-400">
                        {formatGBFromKB(d.usedKB)}/{formatGBFromKB(d.sizeKB)} ({d.usePercent}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full ${
                          d.usePercent > 88 ? 'bg-rose-500' : d.usePercent > 72 ? 'bg-amber-500' : 'bg-sky-500'
                        }`}
                        style={{ width: `${Math.min(100, d.usePercent)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {subTab === 'proc' && (
            <div className="space-y-1">
              <div className="text-[10px] text-slate-500 px-1 pb-1">按 CPU 排名前 15 进程（点击右侧可结束）</div>
              {snap.processes.map((p) => (
                <div
                  key={p.pid}
                  className="px-2 py-1.5 rounded border border-slate-800/80 bg-slate-950/60 hover:bg-slate-800/60 flex items-center justify-between gap-1 group"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-slate-200 truncate" title={p.command}>
                      {p.command}
                    </div>
                    <div className="text-[10px] text-slate-500 font-mono">
                      PID {p.pid} · {p.user}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 font-mono">
                    <div className="text-right">
                      <div className={p.cpu > 50 ? 'text-rose-400' : 'text-sky-400'}>{p.cpu.toFixed(1)}%</div>
                      <div className="text-[9px] text-slate-500">{p.mem.toFixed(1)}%M</div>
                    </div>
                    <button
                      onClick={() => handleKillProc(p.pid, p.command)}
                      title="强制结束进程 (kill -9)"
                      className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-rose-500/20 text-rose-400"
                    >
                      <Skull className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {subTab === 'ports' && (
            <div className="space-y-1">
              <div className="text-[10px] text-slate-500 px-1 pb-1">当前监听端口 (TCP/UDP)</div>
              {snap.ports.map((pt, i) => (
                <div
                  key={`${pt.proto}-${pt.localAddress}-${i}`}
                  className="px-2 py-1.5 rounded border border-slate-800/80 bg-slate-950/60 space-y-0.5"
                >
                  <div className="flex items-center justify-between font-mono">
                    <span className="text-emerald-400 uppercase text-[10px]">{pt.proto}</span>
                    <span className="text-slate-200 truncate ml-2">{pt.localAddress}</span>
                  </div>
                  {pt.process && <div className="text-[10px] text-slate-500 truncate">{pt.process}</div>}
                </div>
              ))}
              {snap.ports.length === 0 && <div className="text-center text-slate-500 py-6">未检测到监听端口信息</div>}
            </div>
          )}
        </div>
      )}

      {/* Docker Logs Modal Overlay */}
      {logsModal && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-6"
          onClick={() => setLogsModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl h-[75vh] rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between text-xs">
              <span className="font-semibold flex items-center gap-1.5">
                <Box className="w-4 h-4 text-sky-400" /> Docker 日志 · {logsModal.name}
              </span>
              <button onClick={() => setLogsModal(null)} className="p-1 rounded hover:bg-slate-800 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="flex-1 p-4 overflow-auto font-mono text-[11px] bg-slate-950 text-slate-200 whitespace-pre-wrap break-all select-text">
              {logsModal.content}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
