import React, { useEffect, useState } from 'react';
import { ClipboardList, RefreshCw, Trash2, X } from 'lucide-react';
import { AuditLogItem } from '../../../shared/types';

interface AuditLogModalProps {
  onClose: () => void;
}

const ACTION_LABELS: Record<string, { label: string; cls: string }> = {
  connect_rdp: { label: 'RDP 连接', cls: 'bg-sky-500/15 text-sky-400' },
  connect_ssh: { label: 'SSH 连接', cls: 'bg-emerald-500/15 text-emerald-400' },
  batch_exec: { label: '批量脚本', cls: 'bg-violet-500/15 text-violet-400' },
  sftp_edit: { label: '编辑远程文件', cls: 'bg-amber-500/15 text-amber-400' },
  docker_action: { label: 'Docker 操作', cls: 'bg-cyan-500/15 text-cyan-400' },
  port_forward_start: { label: '端口转发', cls: 'bg-indigo-500/15 text-indigo-400' },
  wol: { label: 'WOL 唤醒', cls: 'bg-orange-500/15 text-orange-400' },
  webdav_auto_sync: { label: 'WebDAV 同步', cls: 'bg-teal-500/15 text-teal-400' },
};

export const AuditLogModal: React.FC<AuditLogModalProps> = ({ onClose }) => {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [query, setQuery] = useState('');

  const load = async () => {
    const list = await window.deskVault.audit.list(250);
    setLogs(list);
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = logs.filter((l) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      l.target.toLowerCase().includes(q) ||
      l.detail.toLowerCase().includes(q) ||
      l.action.toLowerCase().includes(q)
    );
  });

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl h-[78vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden text-xs">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-bold">个人操作审计日志（本地记录最近 500 条）</h3>
          </div>
          <div className="flex items-center gap-1.5">
            <button onClick={load} className="p-1.5 rounded hover:bg-slate-800 text-slate-400">
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={async () => {
                if (!window.confirm('确认清空全部本地操作日志？')) return;
                await window.deskVault.audit.clear();
                setLogs([]);
              }}
              className="p-1.5 rounded hover:bg-rose-500/20 text-rose-400"
              title="清空日志"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <button onClick={onClose} className="p-1.5 rounded hover:bg-slate-800 text-slate-400">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-5 py-2.5 border-b border-slate-800">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="筛选主机名称、命令或操作类型..."
            className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs focus:outline-none focus:border-sky-500"
          />
        </div>

        <div className="flex-1 overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-slate-900/95 border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2 px-4 w-40">时间</th>
                <th className="py-2 px-3 w-28">操作</th>
                <th className="py-2 px-3 w-44">目标</th>
                <th className="py-2 px-3">详情</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filtered.map((l) => {
                const meta = ACTION_LABELS[l.action] || { label: l.action, cls: 'bg-slate-800 text-slate-300' };
                return (
                  <tr key={l.id} className="hover:bg-slate-800/40">
                    <td className="py-2 px-4 font-mono text-[11px] text-slate-400">
                      {new Date(l.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 px-3">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${meta.cls}`}>{meta.label}</span>
                    </td>
                    <td className="py-2 px-3 font-medium text-slate-200 truncate max-w-[180px]">{l.target}</td>
                    <td className="py-2 px-3 font-mono text-[11px] text-slate-400 truncate max-w-[260px]" title={l.detail}>
                      {l.detail || '-'}
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-slate-500">
                    暂无操作记录
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
