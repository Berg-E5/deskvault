import React, { useEffect, useRef, useState } from 'react';
import { Activity, Download, Play, Radar, Route, Square, X } from 'lucide-react';
import { DiscoveredHost, FolderItem } from '../../../shared/types';

interface NetworkToolsModalProps {
  folders: FolderItem[];
  onClose: () => void;
  onImported: () => void;
}

export const NetworkToolsModal: React.FC<NetworkToolsModalProps> = ({ folders, onClose, onImported }) => {
  const [tab, setTab] = useState<'ping' | 'trace' | 'lan'>('ping');

  // Continuous Ping state
  const [pingHost, setPingHost] = useState('223.5.5.5');
  const [pingRunning, setPingRunning] = useState(false);
  const [pingSamples, setPingSamples] = useState<Array<{ seq: number; alive: boolean; ms: number | null }>>([]);
  const pingRunningRef = useRef(false);

  // Traceroute state
  const [traceHost, setTraceHost] = useState('223.5.5.5');
  const [traceLoading, setTraceLoading] = useState(false);
  const [traceLines, setTraceLines] = useState<string[]>([]);

  // LAN Scanner state
  const [subnet, setSubnet] = useState('192.168.1');
  const [scanning, setScanning] = useState(false);
  const [discovered, setDiscovered] = useState<DiscoveredHost[]>([]);
  const [selectedImport, setSelectedImport] = useState<Set<string>>(new Set());
  const [targetFolderId, setTargetFolderId] = useState<string>('');
  const [scanMsg, setScanMsg] = useState('');

  useEffect(() => {
    window.deskVault.net
      .localSubnet()
      .then((s) => setSubnet(s))
      .catch(() => {});
    return () => {
      pingRunningRef.current = false;
    };
  }, []);

  const startPing = async () => {
    if (!pingHost.trim()) return;
    pingRunningRef.current = true;
    setPingRunning(true);
    setPingSamples([]);
    let seq = 1;
    while (pingRunningRef.current) {
      const res = await window.deskVault.net.pingOnce(pingHost.trim());
      if (!pingRunningRef.current) break;
      setPingSamples((prev) => [...prev.slice(-49), { seq: seq++, alive: res.alive, ms: res.latencyMs }]);
      await new Promise((r) => setTimeout(r, 900));
    }
    setPingRunning(false);
  };

  const stopPing = () => {
    pingRunningRef.current = false;
    setPingRunning(false);
  };

  const runTrace = async () => {
    if (!traceHost.trim()) return;
    setTraceLoading(true);
    setTraceLines([]);
    try {
      const lines = await window.deskVault.net.traceroute(traceHost.trim());
      setTraceLines(lines);
    } catch (err) {
      setTraceLines([err instanceof Error ? err.message : String(err)]);
    } finally {
      setTraceLoading(false);
    }
  };

  const runLanScan = async () => {
    setScanning(true);
    setDiscovered([]);
    setSelectedImport(new Set());
    setScanMsg('正在并发扫描网段开放的 RDP(3389) / SSH(22) / VNC(5900) / Telnet(23)...');
    try {
      const list = await window.deskVault.net.scanLan(subnet);
      setDiscovered(list);
      const keys = new Set<string>();
      for (const h of list) {
        for (const p of h.openPorts) keys.add(`${h.ip}:${p.port}:${p.protocol}`);
      }
      setSelectedImport(keys);
      setScanMsg(`扫描完成，发现 ${list.length} 台开放远程服务的主机`);
    } catch (err) {
      setScanMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setScanning(false);
    }
  };

  const importDiscovered = async () => {
    let count = 0;
    for (const h of discovered) {
      for (const p of h.openPorts) {
        const key = `${h.ip}:${p.port}:${p.protocol}`;
        if (!selectedImport.has(key)) continue;
        await window.deskVault.entry.save({
          folderId: targetFolderId || null,
          name: `LAN-${h.ip.split('.')[3]}-${p.protocol.toUpperCase()}`,
          protocol: p.protocol,
          host: h.ip,
          port: p.port,
          credentialMode: 'inherit',
          credentialId: null,
          notes: `局域网自动扫描发现 (${h.ip}:${p.port})`,
        });
        count++;
      }
    }
    if (count > 0) {
      onImported();
      setScanMsg(`已成功批量导入 ${count} 条会话到左侧列表！`);
    }
  };

  const okSamples = pingSamples.filter((s) => s.alive && s.ms !== null).map((s) => s.ms as number);
  const lossPct =
    pingSamples.length > 0 ? Math.round(((pingSamples.length - okSamples.length) / pingSamples.length) * 100) : 0;
  const avgMs = okSamples.length > 0 ? Math.round(okSamples.reduce((a, b) => a + b, 0) / okSamples.length) : 0;
  const maxMs = Math.max(20, ...okSamples);

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl h-[82vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden text-xs">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Radar className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-bold">网络诊断与局域网发现工具箱</h3>
          </div>
          <button
            onClick={() => {
              stopPing();
              onClose();
            }}
            className="p-1 rounded hover:bg-slate-800 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-2.5 border-b border-slate-800 flex gap-5">
          {(
            [
              ['ping', '持续 Ping 延迟曲线', Activity],
              ['trace', 'Traceroute 路由追踪', Route],
              ['lan', '局域网主机自动扫描', Radar],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`pb-2 border-b-2 font-medium flex items-center gap-1.5 ${
                tab === id ? 'border-sky-500 text-sky-400' : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="p-5 flex-1 overflow-y-auto space-y-4">
          {tab === 'ping' && (
            <>
              <div className="flex gap-2">
                <input
                  value={pingHost}
                  onChange={(e) => setPingHost(e.target.value)}
                  placeholder="输入目标域名或 IP"
                  className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 font-mono"
                />
                {pingRunning ? (
                  <button
                    onClick={stopPing}
                    className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold flex items-center gap-1"
                  >
                    <Square className="w-3.5 h-3.5" /> 停止
                  </button>
                ) : (
                  <button
                    onClick={startPing}
                    className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold flex items-center gap-1"
                  >
                    <Play className="w-3.5 h-3.5" /> 开始持续 Ping
                  </button>
                )}
              </div>

              <div className="grid grid-cols-4 gap-2.5">
                {[
                  ['已发送', `${pingSamples.length}`],
                  ['平均延迟', okSamples.length ? `${avgMs} ms` : '-'],
                  ['最小 / 最大', okSamples.length ? `${Math.min(...okSamples)} / ${Math.max(...okSamples)} ms` : '-'],
                  ['丢包率', `${lossPct}%`],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                    <div className="text-[11px] text-slate-400">{k}</div>
                    <div className="text-base font-bold font-mono text-sky-300 mt-0.5">{v}</div>
                  </div>
                ))}
              </div>

              {/* SVG Live Latency Chart */}
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-4">
                <div className="text-[11px] text-slate-400 mb-2">实时延迟折线（ms）</div>
                <svg viewBox="0 0 600 160" className="w-full h-44">
                  <line x1="0" y1="80" x2="600" y2="80" stroke="rgba(148,163,184,0.15)" strokeDasharray="4 4" />
                  <line x1="0" y1="150" x2="600" y2="150" stroke="rgba(148,163,184,0.2)" />
                  {pingSamples.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth="2"
                      points={pingSamples
                        .map((s, i) => {
                          const x = (i / Math.max(1, pingSamples.length - 1)) * 590 + 5;
                          const y = s.alive && s.ms !== null ? 148 - (s.ms / maxMs) * 130 : 148;
                          return `${x.toFixed(1)},${y.toFixed(1)}`;
                        })
                        .join(' ')}
                    />
                  )}
                  {pingSamples.map((s, i) => {
                    const x = (i / Math.max(1, pingSamples.length - 1)) * 590 + 5;
                    const y = s.alive && s.ms !== null ? 148 - (s.ms / maxMs) * 130 : 148;
                    return (
                      <circle
                        key={s.seq}
                        cx={x}
                        cy={y}
                        r={s.alive ? 3 : 4}
                        fill={s.alive ? '#38bdf8' : '#f43f5e'}
                      />
                    );
                  })}
                </svg>
              </div>
            </>
          )}

          {tab === 'trace' && (
            <>
              <div className="flex gap-2">
                <input
                  value={traceHost}
                  onChange={(e) => setTraceHost(e.target.value)}
                  placeholder="输入目标域名或 IP"
                  className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 font-mono"
                />
                <button
                  disabled={traceLoading}
                  onClick={runTrace}
                  className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold"
                >
                  {traceLoading ? '追踪中...' : '开始路由追踪'}
                </button>
              </div>
              <pre className="rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-[11px] text-slate-200 min-h-[300px] max-h-[380px] overflow-auto whitespace-pre-wrap">
                {traceLoading
                  ? '正在执行 tracert -d 路由探测，请稍候约 5~15 秒...'
                  : traceLines.length > 0
                    ? traceLines.join('\n')
                    : '点击上方按钮追踪到目标主机的网络跳数与延迟。'}
              </pre>
            </>
          )}

          {tab === 'lan' && (
            <>
              <div className="flex items-center gap-2">
                <span className="text-slate-400 shrink-0">扫描网段：</span>
                <input
                  value={subnet}
                  onChange={(e) => setSubnet(e.target.value)}
                  placeholder="192.168.1"
                  className="w-40 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 font-mono"
                />
                <span className="text-slate-500 font-mono">.1 ~ .254</span>
                <button
                  disabled={scanning}
                  onClick={runLanScan}
                  className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold"
                >
                  {scanning ? '扫描中...' : '一键扫描局域网'}
                </button>
              </div>

              {scanMsg && <div className="text-sky-300 text-[11px]">{scanMsg}</div>}

              {discovered.length > 0 && (
                <>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-400">导入到文件夹：</span>
                      <select
                        value={targetFolderId}
                        onChange={(e) => setTargetFolderId(e.target.value)}
                        className="rounded bg-slate-950 border border-slate-700 px-2.5 py-1"
                      >
                        <option value="">（根目录）</option>
                        {folders.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      disabled={selectedImport.size === 0}
                      onClick={importDiscovered}
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" /> 导入所选 ({selectedImport.size})
                    </button>
                  </div>

                  <div className="rounded-xl border border-slate-800 divide-y divide-slate-800/70 max-h-72 overflow-y-auto">
                    {discovered.map((h) => (
                      <div key={h.ip} className="px-3.5 py-2.5 bg-slate-950/60 flex items-center justify-between gap-3">
                        <div>
                          <span className="font-mono font-semibold text-slate-200">{h.ip}</span>
                          <span className="text-[10px] text-emerald-400 ml-2">{h.latencyMs}ms</span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {h.openPorts.map((p) => {
                            const key = `${h.ip}:${p.port}:${p.protocol}`;
                            return (
                              <label
                                key={key}
                                className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 text-slate-200 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={selectedImport.has(key)}
                                  onChange={() => {
                                    setSelectedImport((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(key)) next.delete(key);
                                      else next.add(key);
                                      return next;
                                    });
                                  }}
                                />
                                <span className="uppercase font-mono text-[11px]">
                                  {p.protocol}:{p.port}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
