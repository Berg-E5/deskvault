import React, { useState } from 'react';
import { CheckCircle2, Play, Terminal, X, XCircle } from 'lucide-react';
import { BatchExecResult, SessionEntry, SnippetItem } from '../../../shared/types';

interface BatchRunnerModalProps {
  entries: SessionEntry[];
  snippets: SnippetItem[];
  onClose: () => void;
}

export const BatchRunnerModal: React.FC<BatchRunnerModalProps> = ({ entries, snippets, onClose }) => {
  const sshEntries = entries.filter((e) => e.protocol === 'ssh' || e.protocol === 'sftp');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set(sshEntries.slice(0, 5).map((e) => e.id)));
  const [command, setCommand] = useState('uptime && df -h /');
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<BatchExecResult[]>([]);

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleRun = async () => {
    if (selectedIds.size === 0 || !command.trim()) return;
    setRunning(true);
    setResults([]);
    try {
      const res = await window.deskVault.ssh.batchExec(Array.from(selectedIds), command);
      setResults(res);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-4xl h-[84vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden text-xs">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-bold">多主机并行批量脚本执行器</h3>
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-slate-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 flex min-h-0">
          {/* Left host checklist */}
          <div className="w-60 border-r border-slate-800 bg-slate-950/50 flex flex-col">
            <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between">
              <span className="font-semibold text-slate-300">目标主机 ({selectedIds.size}/{sshEntries.length})</span>
              <button
                onClick={() =>
                  setSelectedIds(
                    selectedIds.size === sshEntries.length ? new Set() : new Set(sshEntries.map((e) => e.id)),
                  )
                }
                className="text-sky-400 hover:underline text-[11px]"
              >
                {selectedIds.size === sshEntries.length ? '清空' : '全选'}
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {sshEntries.map((e) => (
                <label
                  key={e.id}
                  className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-slate-800/70 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.has(e.id)}
                    onChange={() => toggleId(e.id)}
                  />
                  <span className="truncate text-slate-200">{e.name}</span>
                </label>
              ))}
              {sshEntries.length === 0 && (
                <div className="py-8 text-center text-slate-500">请先添加 SSH 主机</div>
              )}
            </div>
          </div>

          {/* Right command + results */}
          <div className="flex-1 flex flex-col min-w-0 p-4 gap-3 overflow-hidden">
            <div className="space-y-2 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-300">执行脚本 / Shell 命令</span>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) setCommand(e.target.value);
                  }}
                  className="rounded bg-slate-950 border border-slate-700 px-2 py-1 text-[11px] text-slate-300"
                >
                  <option value="">从常用命令片段填充...</option>
                  {snippets.map((s) => (
                    <option key={s.id} value={s.command}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                rows={3}
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder="输入要在所选全部 Linux 主机上并行执行的命令或脚本..."
                className="w-full rounded-lg bg-slate-950 border border-slate-700 p-2.5 font-mono text-slate-100 focus:outline-none focus:border-sky-500"
              />
              <div className="flex justify-end">
                <button
                  disabled={running || selectedIds.size === 0 || !command.trim()}
                  onClick={handleRun}
                  className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{running ? '正在并行执行...' : `在 ${selectedIds.size} 台主机上执行`}</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {results.map((r) => (
                <div key={r.entryId} className="rounded-xl border border-slate-800 bg-slate-950/80 overflow-hidden">
                  <div className="px-3 py-2 border-b border-slate-800/80 flex items-center justify-between bg-slate-900/70">
                    <div className="flex items-center gap-2">
                      {r.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-rose-400" />
                      )}
                      <span className="font-semibold text-slate-200">{r.entryName}</span>
                    </div>
                    <span className="text-[11px] text-slate-400 font-mono">
                      {r.error ? '连接/执行失败' : `Exit ${r.exitCode ?? 0}`} · {r.durationMs}ms
                    </span>
                  </div>
                  <pre className="p-3 font-mono text-[11px] whitespace-pre-wrap break-all max-h-48 overflow-y-auto text-slate-200">
                    {r.error ? r.error : [r.stdout, r.stderr].filter(Boolean).join('\n') || '（无输出）'}
                  </pre>
                </div>
              ))}
              {!running && results.length === 0 && (
                <div className="py-12 text-center text-slate-500">执行结果将按主机实时卡片展示在这里。</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
