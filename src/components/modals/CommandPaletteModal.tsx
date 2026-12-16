import React, { useEffect, useMemo, useState } from 'react';
import { Command, CornerDownLeft, Search } from 'lucide-react';
import { SessionEntry } from '../../../shared/types';
import { ProtocolBadge } from '../SidebarTree';

export interface PaletteAction {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
}

interface CommandPaletteModalProps {
  entries: SessionEntry[];
  actions: PaletteAction[];
  onConnectEntry: (entry: SessionEntry) => void;
  onClose: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  entries,
  actions,
  onConnectEntry,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedEntries = entries
      .filter((e) => !q || e.name.toLowerCase().includes(q) || e.tags.some((t) => t.toLowerCase().includes(q)))
      .slice(0, 12)
      .map((e) => ({
        key: `entry:${e.id}`,
        kind: 'entry' as const,
        entry: e,
        label: e.name,
        hint: e.protocol.toUpperCase(),
        run: () => onConnectEntry(e),
      }));

    const matchedActions = actions
      .filter((a) => !q || a.label.toLowerCase().includes(q) || (a.hint || '').toLowerCase().includes(q))
      .map((a) => ({
        key: `action:${a.id}`,
        kind: 'action' as const,
        label: a.label,
        hint: a.hint || '操作',
        run: a.run,
      }));

    return [...matchedEntries, ...matchedActions];
  }, [entries, actions, query, onConnectEntry]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  const execute = (idx: number) => {
    const item = items[idx];
    if (!item) return;
    onClose();
    item.run();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center pt-[12vh] p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden text-xs"
      >
        <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center gap-2">
          <Search className="w-4 h-4 text-sky-400 shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                execute(activeIdx);
              } else if (e.key === 'Escape') {
                onClose();
              }
            }}
            placeholder="输入主机名称或功能指令（↑↓ 选择，Enter 直连/执行）..."
            className="flex-1 bg-transparent text-sm text-slate-100 placeholder-slate-500 focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-400">ESC</kbd>
        </div>

        <div className="max-h-96 overflow-y-auto p-1.5 space-y-0.5">
          {items.map((item, idx) => (
            <button
              key={item.key}
              onMouseEnter={() => setActiveIdx(idx)}
              onClick={() => execute(idx)}
              className={`w-full px-3 py-2 rounded-lg flex items-center justify-between text-left transition-colors ${
                idx === activeIdx ? 'bg-sky-600/25 text-sky-100' : 'text-slate-300 hover:bg-slate-800/60'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {item.kind === 'entry' ? (
                  <ProtocolBadge protocol={item.entry.protocol} />
                ) : (
                  <Command className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                )}
                <span className="truncate font-medium">{item.label}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">{item.hint}</span>
                {idx === activeIdx && <CornerDownLeft className="w-3 h-3 text-sky-400" />}
              </div>
            </button>
          ))}
          {items.length === 0 && <div className="py-8 text-center text-slate-500">没有匹配的主机或指令</div>}
        </div>
      </div>
    </div>
  );
};
