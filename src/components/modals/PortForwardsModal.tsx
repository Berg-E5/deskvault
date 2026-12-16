import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, Play, Plus, RefreshCw, Square, Trash2, X } from 'lucide-react';
import {
  PortForwardRule,
  PortForwardRuntimeStatus,
  PortForwardType,
  SessionEntry,
} from '../../../shared/types';

interface PortForwardsModalProps {
  rules: PortForwardRule[];
  entries: SessionEntry[];
  onClose: () => void;
  onChanged: () => void;
}

export const PortForwardsModal: React.FC<PortForwardsModalProps> = ({ rules, entries, onClose, onChanged }) => {
  const sshEntries = entries.filter((e) => e.protocol === 'ssh' || e.protocol === 'sftp');
  const [statuses, setStatuses] = useState<Record<string, PortForwardRuntimeStatus>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  // Form
  const [name, setName] = useState('');
  const [sshEntryId, setSshEntryId] = useState(sshEntries[0]?.id || '');
  const [type, setType] = useState<PortForwardType>('local');
  const [bindHost, setBindHost] = useState('127.0.0.1');
  const [bindPort, setBindPort] = useState<number>(13306);
  const [targetHost, setTargetHost] = useState('127.0.0.1');
  const [targetPort, setTargetPort] = useState<number>(3306);

  const refreshStatuses = async () => {
    try {
      const list = await window.deskVault.portForward.statuses();
      const map: Record<string, PortForwardRuntimeStatus> = {};
      for (const s of list) map[s.ruleId] = s;
      setStatuses(map);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    refreshStatuses();
    const timer = window.setInterval(refreshStatuses, 2000);
    return () => window.clearInterval(timer);
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim() || !sshEntryId || !bindPort) {
      setError('请填写规则名称、选择 SSH 主机并指定监听端口');
      return;
    }
    try {
      await window.deskVault.portForward.save({
        name: name.trim(),
        sshEntryId,
        type,
        bindHost: bindHost.trim() || '127.0.0.1',
        bindPort: Number(bindPort),
        targetHost: type === 'dynamic' ? '' : targetHost.trim() || '127.0.0.1',
        targetPort: type === 'dynamic' ? 0 : Number(targetPort),
      });
      setName('');
      onChanged();
      await refreshStatuses();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const toggleRule = async (rule: PortForwardRule) => {
    setBusyId(rule.id);
    setError('');
    try {
      const st = statuses[rule.id];
      if (st?.state === 'running') {
        await window.deskVault.portForward.stop(rule.id);
      } else {
        await window.deskVault.portForward.start(rule.id);
      }
      await refreshStatuses();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const entryNameById = new Map(entries.map((e) => [e.id, e.name]));

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden text-xs">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-bold">SSH 端口转发隧道管理（-L 本地 / -R 远程 / -D SOCKS5）</h3>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={refreshStatuses} className="p-1 rounded hover:bg-slate-800 text-slate-400">
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button onClick={onClose} className="p-1 rounded hover:bg-slate-800 text-slate-400">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* Add Rule Form */}
          <form onSubmit={handleCreate} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-3">
            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5 text-sky-400" /> 新增转发规则
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="规则名，如 生产 MySQL 映射"
                className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5"
              />
              <select
                value={sshEntryId}
                onChange={(e) => setSshEntryId(e.target.value)}
                className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5"
              >
                <option value="">-- 选择 SSH 跳板/主机 --</option>
                {sshEntries.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as PortForwardType)}
                className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5"
              >
                <option value="local">本地转发 (-L 映射远程到本地)</option>
                <option value="remote">远程转发 (-R 映射本地到远程)</option>
                <option value="dynamic">动态代理 (-D 本地 SOCKS5)</option>
              </select>
            </div>

            <div className="grid grid-cols-4 gap-2.5">
              <input
                value={bindHost}
                onChange={(e) => setBindHost(e.target.value)}
                placeholder="监听地址 (127.0.0.1)"
                className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 font-mono"
              />
              <input
                type="number"
                value={bindPort}
                onChange={(e) => setBindPort(Number(e.target.value))}
                placeholder="监听端口"
                className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 font-mono"
              />
              {type !== 'dynamic' ? (
                <>
                  <input
                    value={targetHost}
                    onChange={(e) => setTargetHost(e.target.value)}
                    placeholder="目标主机 (如 127.0.0.1)"
                    className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 font-mono"
                  />
                  <input
                    type="number"
                    value={targetPort}
                    onChange={(e) => setTargetPort(Number(e.target.value))}
                    placeholder="目标端口 (如 3306)"
                    className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 font-mono"
                  />
                </>
              ) : (
                <div className="col-span-2 flex items-center text-[11px] text-slate-400 px-2">
                  将在本地开启 socks5://{bindHost}:{bindPort} 代理
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold"
              >
                添加规则
              </button>
            </div>
          </form>

          {error && <div className="rounded-lg bg-rose-500/15 text-rose-300 px-3 py-2">{error}</div>}

          {/* Rules List */}
          <div className="space-y-2">
            {rules.map((r) => {
              const st = statuses[r.id];
              const isRunning = st?.state === 'running';
              const isBusy = busyId === r.id;
              return (
                <div
                  key={r.id}
                  className="p-3 rounded-xl border border-slate-800 bg-slate-950/60 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                          r.type === 'local'
                            ? 'bg-sky-500/20 text-sky-300'
                            : r.type === 'remote'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-violet-500/20 text-violet-300'
                        }`}
                      >
                        {r.type === 'local' ? '-L 本地' : r.type === 'remote' ? '-R 远程' : '-D SOCKS5'}
                      </span>
                      <span className="font-semibold text-slate-200 truncate">{r.name}</span>
                      <span className="text-[11px] text-slate-500">
                        经由：{entryNameById.get(r.sshEntryId) || '未知主机'}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-400">
                      {r.type === 'dynamic'
                        ? `socks5://${r.bindHost}:${r.bindPort}`
                        : `${r.bindHost}:${r.bindPort}  →  ${r.targetHost}:${r.targetPort}`}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                        isRunning ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {isRunning ? `运行中 (${st.activeConnections} 连接)` : '已停止'}
                    </span>
                    <button
                      disabled={isBusy}
                      onClick={() => toggleRule(r)}
                      className={`px-3 py-1 rounded-lg font-medium flex items-center gap-1 ${
                        isRunning
                          ? 'bg-rose-600/25 hover:bg-rose-600/40 text-rose-300'
                          : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      }`}
                    >
                      {isRunning ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                      <span>{isBusy ? '处理中' : isRunning ? '停止' : '启动'}</span>
                    </button>
                    <button
                      onClick={async () => {
                        await window.deskVault.portForward.delete(r.id);
                        onChanged();
                      }}
                      className="p-1.5 rounded hover:bg-rose-600/20 text-slate-400 hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
            {rules.length === 0 && (
              <div className="py-8 text-center text-slate-500">暂无端口转发规则，上方新增后即可一键开启隧道。</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
