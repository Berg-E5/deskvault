import React, { useMemo, useState } from 'react';
import {
  Activity,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Copy,
  CopyPlus,
  Download,
  ExternalLink,
  Folder,
  FolderOpen,
  FolderPlus,
  Globe,
  HardDrive,
  KeyRound,
  Lock,
  Monitor,
  MonitorPlay,
  Pencil,
  PictureInPicture2,
  Play,
  Plus,
  Power,
  RadioTower,
  Search,
  Settings,
  Square,
  Star,
  Terminal,
  Trash2,
} from 'lucide-react';
import { CheckResult, FolderItem, ProtocolType, SessionEntry } from '../../shared/types';
import { ENV_COLOR_META } from '../utils/envColor';

interface SidebarTreeProps {
  width: number;
  folders: FolderItem[];
  entries: SessionEntry[];
  openEntryIds: Set<string>;
  checks: Record<string, CheckResult>;
  checkingIds: Set<string>;
  selectedEntryId: string | null;
  searchInputRef: React.RefObject<HTMLInputElement>;
  onSelectEntry: (entry: SessionEntry) => void;
  onConnectEntry: (entry: SessionEntry) => void;
  onBatchConnect: (entries: SessionEntry[]) => void;
  onCheckEntries: (entries: SessionEntry[]) => void;
  onCreateEntry: (folderId: string | null) => void;
  onEditEntry: (entry: SessionEntry) => void;
  onDuplicateEntry: (entry: SessionEntry) => void;
  onDeleteEntry: (entry: SessionEntry) => void;
  onMoveEntry: (entryId: string, targetFolderId: string | null, sortOrder?: number) => void;
  onMoveFolder: (folderId: string, targetParentId: string | null, sortOrder?: number) => void;
  onWakeEntry: (entry: SessionEntry) => void;
  onToggleFavorite: (entry: SessionEntry) => void;
  onCreateFolder: (parentId: string | null) => void;
  onEditFolder: (folder: FolderItem) => void;
  onDeleteFolder: (folder: FolderItem) => void;
  onCopyUsername: (entry: SessionEntry) => void;
  onCopyPassword: (entry: SessionEntry) => void;
  onOpenCredentials: () => void;
  onOpenImportExport: () => void;
  onOpenSettings: () => void;
  onLockVault: () => void;
}

export function ProtocolBadge({ protocol }: { protocol: ProtocolType }) {
  switch (protocol) {
    case 'rdp':
      return <Monitor className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
    case 'ssh':
      return <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
    case 'sftp':
      return <HardDrive className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
    case 'vnc':
      return <MonitorPlay className="w-3.5 h-3.5 text-violet-400 shrink-0" />;
    case 'web':
      return <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />;
    case 'telnet':
      return <RadioTower className="w-3.5 h-3.5 text-orange-400 shrink-0" />;
  }
}

export const SidebarTree: React.FC<SidebarTreeProps> = ({
  width,
  folders,
  entries,
  openEntryIds,
  checks,
  checkingIds,
  selectedEntryId,
  searchInputRef,
  onSelectEntry,
  onConnectEntry,
  onBatchConnect,
  onCheckEntries,
  onCreateEntry,
  onEditEntry,
  onDuplicateEntry,
  onDeleteEntry,
  onMoveEntry,
  onMoveFolder,
  onWakeEntry,
  onToggleFavorite,
  onCreateFolder,
  onEditFolder,
  onDeleteFolder,
  onCopyUsername,
  onCopyPassword,
  onOpenCredentials,
  onOpenImportExport,
  onOpenSettings,
  onLockVault,
}) => {
  const [query, setQuery] = useState('');
  const [filterProto, setFilterProto] = useState<'all' | 'fav' | ProtocolType>('all');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [multiSelect, setMultiSelect] = useState(false);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<
    | { x: number; y: number; kind: 'entry'; entry: SessionEntry }
    | { x: number; y: number; kind: 'folder'; folder: FolderItem }
    | null
  >(null);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (filterProto === 'fav' && !e.favorite) return false;
      if (filterProto !== 'all' && filterProto !== 'fav' && e.protocol !== filterProto) return false;
      if (!q) return true;
      return (
        e.name.toLowerCase().includes(q) ||
        e.host.toLowerCase().includes(q) ||
        e.url.toLowerCase().includes(q) ||
        e.tags.some((t) => t.toLowerCase().includes(q)) ||
        e.notes.toLowerCase().includes(q)
      );
    });
  }, [entries, query, filterProto]);

  const entriesByFolder = useMemo(() => {
    const map = new Map<string | null, SessionEntry[]>();
    for (const e of filteredEntries) {
      const list = map.get(e.folderId) || [];
      list.push(e);
      map.set(e.folderId, list);
    }
    return map;
  }, [filteredEntries]);

  const foldersByParent = useMemo(() => {
    const map = new Map<string | null, FolderItem[]>();
    for (const f of folders) {
      const list = map.get(f.parentId) || [];
      list.push(f);
      map.set(f.parentId, list);
    }
    return map;
  }, [folders]);

  const collectFolderEntries = (folderId: string): SessionEntry[] => {
    const folderIds = new Set<string>([folderId]);
    let added = true;
    while (added) {
      added = false;
      for (const f of folders) {
        if (f.parentId && folderIds.has(f.parentId) && !folderIds.has(f.id)) {
          folderIds.add(f.id);
          added = true;
        }
      }
    }
    return entries.filter((e) => e.folderId && folderIds.has(e.folderId));
  };

  const toggleCollapse = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleChecked = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDropOnFolder = (e: React.DragEvent, targetFolderId: string | null) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverTarget(null);
    const kind = e.dataTransfer.getData('application/x-dv-kind');
    const id = e.dataTransfer.getData('application/x-dv-id');
    if (!id) return;
    if (kind === 'entry') {
      onMoveEntry(id, targetFolderId);
    } else if (kind === 'folder' && id !== targetFolderId) {
      onMoveFolder(id, targetFolderId);
    }
  };

  const handleDropOnEntry = (e: React.DragEvent, targetEntry: SessionEntry) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverTarget(null);
    const kind = e.dataTransfer.getData('application/x-dv-kind');
    const id = e.dataTransfer.getData('application/x-dv-id');
    if (kind === 'entry' && id && id !== targetEntry.id) {
      onMoveEntry(id, targetEntry.folderId, targetEntry.sortOrder - 1);
    }
  };

  const renderEntry = (entry: SessionEntry, depth: number) => {
    const isSelected = selectedEntryId === entry.id;
    const isChecked = checkedIds.has(entry.id);
    const isOpen = openEntryIds.has(entry.id);
    const envColor = entry.config.color && entry.config.color !== 'none' ? ENV_COLOR_META[entry.config.color] : null;
    const check = checks[entry.id];
    const isChecking = checkingIds.has(entry.id);
    const isDragOver = dragOverTarget === `entry:${entry.id}`;

    return (
      <div
        key={entry.id}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('application/x-dv-kind', 'entry');
          e.dataTransfer.setData('application/x-dv-id', entry.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOverTarget(`entry:${entry.id}`);
        }}
        onDragLeave={() => setDragOverTarget(null)}
        onDrop={(e) => handleDropOnEntry(e, entry)}
        style={{ paddingLeft: `${depth * 14 + 10}px` }}
        onClick={() => {
          if (multiSelect) toggleChecked(entry.id);
          else onSelectEntry(entry);
        }}
        onDoubleClick={() => {
          if (!multiSelect) onConnectEntry(entry);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setContextMenu({ x: e.clientX, y: e.clientY, kind: 'entry', entry });
        }}
        className={`group pr-2 py-1.5 flex items-center gap-1.5 text-xs cursor-pointer rounded-md mx-1 transition-colors ${
          isDragOver ? 'border-t-2 border-sky-400' : ''
        } ${
          isSelected
            ? 'bg-sky-600/25 text-sky-100 ring-1 ring-sky-500/40'
            : 'hover:bg-slate-800/70 dark:text-slate-300 text-slate-700'
        }`}
      >
        {multiSelect && (
          <span className="text-sky-400 shrink-0">
            {isChecked ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5 text-slate-500" />}
          </span>
        )}
        <ProtocolBadge protocol={entry.protocol} />
        <div className="flex-1 min-w-0 flex items-center gap-1.5">
          {envColor && (
            <span title={envColor.label} className={`w-1.5 h-3.5 rounded-full shrink-0 ${envColor.dotClass}`} />
          )}
          <span className="truncate font-medium">{entry.name}</span>
          {isOpen && (
            <span title="当前已打开会话" className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0 animate-pulse" />
          )}
          {entry.favorite && <Star className="w-2.5 h-2.5 text-amber-400 fill-amber-400 shrink-0" />}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isChecking ? (
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" title="正在检测..." />
          ) : check ? (
            <span
              title={
                check.tcpOpen
                  ? `端口开放 ${check.tcpLatencyMs}ms${check.pingAlive ? ` / Ping ${check.pingLatencyMs}ms` : ''}`
                  : `端口不可达${check.error ? `: ${check.error}` : ''}`
              }
              className={`px-1 py-0.5 rounded text-[9px] font-mono ${
                check.tcpOpen ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
              }`}
            >
              {check.tcpOpen ? `${check.tcpLatencyMs ?? 0}ms` : '离线'}
            </span>
          ) : null}

          <button
            onClick={(e) => {
              e.stopPropagation();
              onConnectEntry(entry);
            }}
            title="连接"
            className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-sky-600/30 text-sky-400"
          >
            <Play className="w-3 h-3 fill-current" />
          </button>
        </div>
      </div>
    );
  };

  const renderFolder = (folder: FolderItem, depth: number) => {
    const isCollapsed = collapsed.has(folder.id) && !query.trim();
    const childFolders = foldersByParent.get(folder.id) || [];
    const childEntries = entriesByFolder.get(folder.id) || [];
    const hasCreds = folder.credentialMode === 'custom' || folder.credentialMode === 'credential';
    const isDragOver = dragOverTarget === `folder:${folder.id}`;

    return (
      <div key={folder.id}>
        <div
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData('application/x-dv-kind', 'folder');
            e.dataTransfer.setData('application/x-dv-id', folder.id);
            e.dataTransfer.effectAllowed = 'move';
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOverTarget(`folder:${folder.id}`);
          }}
          onDragLeave={() => setDragOverTarget(null)}
          onDrop={(e) => handleDropOnFolder(e, folder.id)}
          style={{ paddingLeft: `${depth * 14 + 6}px` }}
          onClick={() => toggleCollapse(folder.id)}
          onContextMenu={(e) => {
            e.preventDefault();
            setContextMenu({ x: e.clientX, y: e.clientY, kind: 'folder', folder });
          }}
          className={`group pr-2 py-1.5 flex items-center gap-1.5 text-xs cursor-pointer rounded-md mx-1 transition-colors ${
            isDragOver ? 'bg-sky-500/25 ring-1 ring-sky-400' : 'hover:bg-slate-800/60'
          } dark:text-slate-200 text-slate-800`}
        >
          {isCollapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          )}
          {isCollapsed ? (
            <Folder className="w-3.5 h-3.5 text-amber-400/90 shrink-0" />
          ) : (
            <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          )}
          <span className="truncate font-semibold flex-1">{folder.name}</span>
          {hasCreds && (
            <span title="此文件夹已配置继承凭据" className="text-sky-400 shrink-0">
              <KeyRound className="w-3 h-3" />
            </span>
          )}
          <span className="text-[10px] text-slate-500 group-hover:hidden">{childEntries.length}</span>
          <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onCreateEntry(folder.id);
              }}
              title="在此文件夹新建会话"
              className="p-0.5 rounded hover:bg-slate-700 text-sky-400"
            >
              <Plus className="w-3 h-3" />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                const list = collectFolderEntries(folder.id);
                if (list.length > 0) onBatchConnect(list);
              }}
              title="批量连接此文件夹内全部会话"
              className="p-0.5 rounded hover:bg-slate-700 text-emerald-400"
            >
              <Play className="w-3 h-3" />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                const list = collectFolderEntries(folder.id);
                if (list.length > 0) onCheckEntries(list);
              }}
              title="批量检测在线状态"
              className="p-0.5 rounded hover:bg-slate-700 text-amber-400"
            >
              <Activity className="w-3 h-3" />
            </button>
          </div>
        </div>

        {!isCollapsed && (
          <div>
            {childFolders.map((cf) => renderFolder(cf, depth + 1))}
            {childEntries.map((ce) => renderEntry(ce, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const selectedBatchEntries = entries.filter((e) => checkedIds.has(e.id));

  return (
    <aside
      style={{ width: `${width}px` }}
      className="shrink-0 flex flex-col border-r dark:border-slate-800 border-slate-200 dark:bg-slate-900/75 bg-slate-50 h-full"
      onClick={() => setContextMenu(null)}
    >
      {/* Top Action Header */}
      <div className="p-2.5 border-b dark:border-slate-800 border-slate-200 space-y-2">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => onCreateEntry(null)}
            className="flex-1 py-1.5 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium flex items-center justify-center gap-1 shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新建会话</span>
          </button>
          <button
            onClick={() => onCreateFolder(null)}
            title="新建分组文件夹"
            className="p-1.5 rounded-lg border dark:border-slate-700 border-slate-300 dark:hover:bg-slate-800 hover:bg-slate-200 dark:text-slate-300 text-slate-700"
          >
            <FolderPlus className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              setMultiSelect((v) => !v);
              setCheckedIds(new Set());
            }}
            title="多选批量操作"
            className={`p-1.5 rounded-lg border ${
              multiSelect
                ? 'border-sky-500 bg-sky-500/20 text-sky-300'
                : 'dark:border-slate-700 border-slate-300 dark:hover:bg-slate-800 hover:bg-slate-200 dark:text-slate-300 text-slate-700'
            }`}
          >
            <CheckSquare className="w-4 h-4" />
          </button>
          <button
            onClick={() => onCheckEntries(filteredEntries)}
            title="检测全部会话在线状态 (Ping & 端口)"
            className="p-1.5 rounded-lg border dark:border-slate-700 border-slate-300 dark:hover:bg-slate-800 hover:bg-slate-200 text-emerald-400"
          >
            <Activity className="w-4 h-4" />
          </button>
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            ref={searchInputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索名称 / IP / 标签 (Ctrl+K)"
            className="w-full pl-8 pr-2.5 py-1.5 rounded-lg text-xs dark:bg-slate-950 bg-white border dark:border-slate-800 border-slate-300 dark:text-slate-100 text-slate-900 placeholder-slate-500 focus:outline-none focus:border-sky-500"
          />
        </div>

        {/* Protocol Filter Pills */}
        <div className="flex flex-wrap gap-1">
          {(
            [
              ['all', '全部'],
              ['fav', '★'],
              ['rdp', 'RDP'],
              ['ssh', 'SSH'],
              ['sftp', 'SFTP'],
              ['vnc', 'VNC'],
              ['web', 'Web'],
              ['telnet', 'Telnet'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setFilterProto(id)}
              className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                filterProto === id
                  ? 'bg-sky-600 text-white'
                  : 'dark:bg-slate-800/80 bg-slate-200 dark:text-slate-400 text-slate-600 dark:hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Batch Bar */}
        {multiSelect && (
          <div className="flex items-center justify-between gap-1.5 pt-1 text-[11px] border-t dark:border-slate-800 border-slate-200">
            <span className="text-slate-400">已选 {selectedBatchEntries.length} 项</span>
            <div className="flex items-center gap-1">
              <button
                disabled={selectedBatchEntries.length === 0}
                onClick={() => onBatchConnect(selectedBatchEntries)}
                className="px-2 py-0.5 rounded bg-sky-600 disabled:opacity-40 text-white"
              >
                批量连接
              </button>
              <button
                disabled={selectedBatchEntries.length === 0}
                onClick={() => onCheckEntries(selectedBatchEntries)}
                className="px-2 py-0.5 rounded bg-emerald-600 disabled:opacity-40 text-white"
              >
                批量检测
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Tree Content (Root drop zone) */}
      <div
        className={`flex-1 overflow-y-auto py-1.5 space-y-0.5 ${dragOverTarget === 'root' ? 'ring-1 ring-inset ring-sky-500/60' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (e.target === e.currentTarget) setDragOverTarget('root');
        }}
        onDrop={(e) => handleDropOnFolder(e, null)}
      >
        {(foldersByParent.get(null) || []).map((f) => renderFolder(f, 0))}
        {(entriesByFolder.get(null) || []).map((e) => renderEntry(e, 0))}

        {folders.length === 0 && entries.length === 0 && (
          <div className="px-4 py-10 text-center text-xs text-slate-500">
            还没有任何会话，点击上方「新建会话」或「导入」开始使用。
          </div>
        )}
      </div>

      {/* Bottom Utility Bar */}
      <div className="p-2 border-t dark:border-slate-800 border-slate-200 grid grid-cols-4 gap-1 text-[11px]">
        <button
          onClick={onOpenCredentials}
          className="py-1.5 rounded-lg dark:hover:bg-slate-800 hover:bg-slate-200 flex flex-col items-center gap-0.5 dark:text-slate-300 text-slate-700"
        >
          <KeyRound className="w-3.5 h-3.5 text-amber-400" />
          <span>凭据库</span>
        </button>
        <button
          onClick={onOpenImportExport}
          className="py-1.5 rounded-lg dark:hover:bg-slate-800 hover:bg-slate-200 flex flex-col items-center gap-0.5 dark:text-slate-300 text-slate-700"
        >
          <Download className="w-3.5 h-3.5 text-sky-400" />
          <span>导入导出</span>
        </button>
        <button
          onClick={onOpenSettings}
          className="py-1.5 rounded-lg dark:hover:bg-slate-800 hover:bg-slate-200 flex flex-col items-center gap-0.5 dark:text-slate-300 text-slate-700"
        >
          <Settings className="w-3.5 h-3.5 text-slate-400" />
          <span>设置/同步</span>
        </button>
        <button
          onClick={onLockVault}
          className="py-1.5 rounded-lg dark:hover:bg-slate-800 hover:bg-slate-200 flex flex-col items-center gap-0.5 dark:text-slate-300 text-slate-700"
        >
          <Lock className="w-3.5 h-3.5 text-rose-400" />
          <span>安全锁</span>
        </button>
      </div>

      {/* Context Menu */}
      {contextMenu && (
        <div
          style={{
            left: Math.min(contextMenu.x, window.innerWidth - 210),
            top: Math.min(contextMenu.y, window.innerHeight - 330),
          }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-52 rounded-lg border border-slate-700 bg-slate-900 shadow-2xl py-1 text-xs text-slate-200"
        >
          {contextMenu.kind === 'entry' ? (
            <>
              <button
                onClick={() => {
                  onConnectEntry(contextMenu.entry);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 hover:bg-sky-600/30 flex items-center gap-2 text-left"
              >
                <Play className="w-3.5 h-3.5 text-sky-400" /> 连接会话
              </button>
              <button
                onClick={() => {
                  window.deskVault.window.popout(contextMenu.entry.id);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 hover:bg-slate-800 flex items-center gap-2 text-left"
              >
                <PictureInPicture2 className="w-3.5 h-3.5 text-cyan-400" /> 独立窗口打开（多屏）
              </button>
              {contextMenu.entry.protocol === 'rdp' && (
                <button
                  onClick={() => {
                    window.deskVault.rdp.launchExternalMstsc(contextMenu.entry.id);
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 hover:bg-slate-800 flex items-center gap-2 text-left"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-sky-300" /> 外部 mstsc 打开
                </button>
              )}
              {contextMenu.entry.config.wolMac && (
                <button
                  onClick={() => {
                    onWakeEntry(contextMenu.entry);
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 hover:bg-slate-800 flex items-center gap-2 text-left"
                >
                  <Power className="w-3.5 h-3.5 text-amber-400" /> 发送 WOL 远程唤醒
                </button>
              )}
              <button
                onClick={() => {
                  onCheckEntries([contextMenu.entry]);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 hover:bg-slate-800 flex items-center gap-2 text-left"
              >
                <Activity className="w-3.5 h-3.5 text-emerald-400" /> Ping / 端口检测
              </button>
              <div className="my-1 border-t border-slate-800" />
              <button
                onClick={() => {
                  onCopyUsername(contextMenu.entry);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 hover:bg-slate-800 flex items-center gap-2 text-left"
              >
                <Copy className="w-3.5 h-3.5 text-slate-400" /> 复制用户名
              </button>
              <button
                onClick={() => {
                  onCopyPassword(contextMenu.entry);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 hover:bg-slate-800 flex items-center gap-2 text-left"
              >
                <KeyRound className="w-3.5 h-3.5 text-amber-400" /> 复制密码（定时清空）
              </button>
              <div className="my-1 border-t border-slate-800" />
              <button
                onClick={() => {
                  onDuplicateEntry(contextMenu.entry);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 hover:bg-slate-800 flex items-center gap-2 text-left"
              >
                <CopyPlus className="w-3.5 h-3.5 text-sky-400" /> 复制/克隆会话
              </button>
              <button
                onClick={() => {
                  onToggleFavorite(contextMenu.entry);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 hover:bg-slate-800 flex items-center gap-2 text-left"
              >
                <Star className="w-3.5 h-3.5 text-amber-400" /> {contextMenu.entry.favorite ? '取消收藏' : '加入收藏'}
              </button>
              <button
                onClick={() => {
                  onEditEntry(contextMenu.entry);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 hover:bg-slate-800 flex items-center gap-2 text-left"
              >
                <Pencil className="w-3.5 h-3.5 text-slate-400" /> 编辑属性
              </button>
              <button
                onClick={() => {
                  onDeleteEntry(contextMenu.entry);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 hover:bg-rose-600/20 text-rose-400 flex items-center gap-2 text-left"
              >
                <Trash2 className="w-3.5 h-3.5" /> 删除会话
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => {
                  onCreateEntry(contextMenu.folder.id);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 hover:bg-slate-800 flex items-center gap-2 text-left"
              >
                <Plus className="w-3.5 h-3.5 text-sky-400" /> 新建会话
              </button>
              <button
                onClick={() => {
                  onCreateFolder(contextMenu.folder.id);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 hover:bg-slate-800 flex items-center gap-2 text-left"
              >
                <FolderPlus className="w-3.5 h-3.5 text-amber-400" /> 新建子文件夹
              </button>
              <button
                onClick={() => {
                  const list = collectFolderEntries(contextMenu.folder.id);
                  if (list.length > 0) onBatchConnect(list);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 hover:bg-slate-800 flex items-center gap-2 text-left"
              >
                <Play className="w-3.5 h-3.5 text-emerald-400" /> 批量连接本组
              </button>
              <button
                onClick={() => {
                  const list = collectFolderEntries(contextMenu.folder.id);
                  if (list.length > 0) onCheckEntries(list);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 hover:bg-slate-800 flex items-center gap-2 text-left"
              >
                <Activity className="w-3.5 h-3.5 text-amber-400" /> 批量检测在线状态
              </button>
              <div className="my-1 border-t border-slate-800" />
              <button
                onClick={() => {
                  onEditFolder(contextMenu.folder);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 hover:bg-slate-800 flex items-center gap-2 text-left"
              >
                <Pencil className="w-3.5 h-3.5 text-slate-400" /> 编辑文件夹 / 继承凭据
              </button>
              <button
                onClick={() => {
                  onDeleteFolder(contextMenu.folder);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 hover:bg-rose-600/20 text-rose-400 flex items-center gap-2 text-left"
              >
                <Trash2 className="w-3.5 h-3.5" /> 删除文件夹
              </button>
            </>
          )}
        </div>
      )}
    </aside>
  );
};
