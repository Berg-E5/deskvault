import React, { useEffect, useRef, useState } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { ITheme, Terminal } from '@xterm/xterm';
import {
  Activity,
  Code2,
  Download,
  FolderOpen,
  History,
  Minus,
  MousePointerClick,
  Palette,
  PictureInPicture2,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from 'lucide-react';
import { AppSettings, QuickConnectRequest, SessionEntry, SnippetItem } from '../../../shared/types';
import { ServerMonitorPanel } from './ServerMonitorPanel';
import { SftpSessionView } from './SftpSessionView';

const DANGEROUS_CMD_RE =
  /(^|\s|;|&|\|)(rm\s+-[a-zA-Z]*[rf][a-zA-Z]*\s+|reboot\b|shutdown\b|poweroff\b|halt\b|init\s+0\b|mkfs\b|dd\s+if=|chmod\s+-R\s+777\s+\/|drop\s+database\b|truncate\s+table\b)/i;

interface SshSessionViewProps {
  tabId: string;
  entry: SessionEntry;
  visible: boolean;
  quick?: QuickConnectRequest;
  isPopout?: boolean;
  snippets: SnippetItem[];
  appSettings?: AppSettings;
  broadcastEnabled: boolean;
  onToggleBroadcast: () => void;
  onSendInput: (tabId: string, data: string) => void;
  onSnippetsChanged: () => void;
  onSettingsUpdated?: (patch: Partial<AppSettings>) => void;
}

const TERMINAL_THEMES: Record<string, { label: string; theme: ITheme }> = {
  finalshell: {
    label: 'FinalShell 深邃',
    theme: {
      background: '#0b101b',
      foreground: '#e2e8f0',
      cursor: '#38bdf8',
      selectionBackground: 'rgba(56, 189, 248, 0.35)',
      black: '#1e293b',
      red: '#f87171',
      green: '#4ade80',
      yellow: '#facc15',
      blue: '#60a5fa',
      magenta: '#c084fc',
      cyan: '#22d3ee',
      white: '#f1f5f9',
    },
  },
  onedark: {
    label: 'One Dark',
    theme: {
      background: '#1e2127',
      foreground: '#abb2bf',
      cursor: '#528bff',
      selectionBackground: 'rgba(82, 139, 255, 0.3)',
      black: '#282c34',
      red: '#e06c75',
      green: '#98c379',
      yellow: '#e5c07b',
      blue: '#61afef',
      magenta: '#c678dd',
      cyan: '#56b6c2',
      white: '#dcdfe4',
    },
  },
  dracula: {
    label: 'Dracula',
    theme: {
      background: '#1e1f29',
      foreground: '#f8f8f2',
      cursor: '#ff79c6',
      selectionBackground: 'rgba(189, 147, 249, 0.35)',
      black: '#21222c',
      red: '#ff5555',
      green: '#50fa7b',
      yellow: '#f1fa8c',
      blue: '#bd93f9',
      magenta: '#ff79c6',
      cyan: '#8be9fd',
      white: '#f8f8f2',
    },
  },
  tokyo: {
    label: 'Tokyo Night',
    theme: {
      background: '#1a1b26',
      foreground: '#c0caf5',
      cursor: '#7aa2f7',
      selectionBackground: 'rgba(122, 162, 247, 0.3)',
      black: '#15161e',
      red: '#f7768e',
      green: '#9ece6a',
      yellow: '#e0af68',
      blue: '#7aa2f7',
      magenta: '#bb9af7',
      cyan: '#7dcfff',
      white: '#a9b1d6',
    },
  },
  solarized: {
    label: 'Solarized Dark',
    theme: {
      background: '#002b36',
      foreground: '#93a1a1',
      cursor: '#2aa198',
      selectionBackground: 'rgba(42, 161, 152, 0.35)',
      black: '#073642',
      red: '#dc322f',
      green: '#859900',
      yellow: '#b58900',
      blue: '#268bd2',
      magenta: '#d33682',
      cyan: '#2aa198',
      white: '#eee8d5',
    },
  },
  matrix: {
    label: '黑客绿 Matrix',
    theme: {
      background: '#050b07',
      foreground: '#4ade80',
      cursor: '#22c55e',
      selectionBackground: 'rgba(34, 197, 94, 0.3)',
      black: '#052e16',
      red: '#f87171',
      green: '#4ade80',
      yellow: '#bef264',
      blue: '#38bdf8',
      magenta: '#a855f7',
      cyan: '#2dd4bf',
      white: '#dcfce7',
    },
  },
};

export const SshSessionView: React.FC<SshSessionViewProps> = ({
  tabId,
  entry,
  visible,
  quick,
  isPopout,
  snippets,
  appSettings,
  broadcastEnabled,
  onToggleBroadcast,
  onSendInput,
  onSnippetsChanged,
  onSettingsUpdated,
}) => {
  const termContainerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const logBufRef = useRef<string[]>([]);
  const sendInputRef = useRef(onSendInput);
  sendInputRef.current = onSendInput;

  const lineBufferRef = useRef('');
  const cwdRef = useRef<string>('');
  const followCwdRef = useRef(true);
  const quickCopyPasteRef = useRef(true);

  const [status, setStatus] = useState<'connecting' | 'connected' | 'disconnected' | 'error'>('connecting');
  const [statusMsg, setStatusMsg] = useState('正在连接...');
  const [fontSize, setFontSize] = useState(entry.config.fontSize || appSettings?.terminalFontSize || 14);
  const [themeKey, setThemeKey] = useState<string>(appSettings?.terminalTheme || 'finalshell');
  const [quickCopyPaste, setQuickCopyPaste] = useState(true);
  const [showMonitor, setShowMonitor] = useState(true);
  const [showBottomSftp, setShowBottomSftp] = useState(true);
  const [bottomHeight, setBottomHeight] = useState(235);
  const [followCwd, setFollowCwd] = useState(true);
  const [syncedSftpPath, setSyncedSftpPath] = useState<string | null>(null);
  const [pendingDangerCmd, setPendingDangerCmd] = useState<string | null>(null);
  const [reconnectIn, setReconnectIn] = useState<number | null>(null);
  const safeGuardActive = Boolean(entry.config.safeGuard || entry.config.color === 'red');
  const autoReconnect = entry.config.autoReconnect !== false;
  const hadConnectedRef = useRef(false);

  const [rightDrawer, setRightDrawer] = useState<'none' | 'snippets' | 'history'>('none');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [connectSeq, setConnectSeq] = useState(0);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [newSnipName, setNewSnipName] = useState('');
  const [newSnipCat, setNewSnipCat] = useState('常用');
  const [newSnipCmd, setNewSnipCmd] = useState('');
  const [addingSnip, setAddingSnip] = useState(false);

  followCwdRef.current = followCwd;
  quickCopyPasteRef.current = quickCopyPaste;

  const syncRemoteCwdAfterCd = async (rawTarget: string) => {
    if (!followCwdRef.current) return;
    let target = rawTarget.trim().replace(/^["']|["']$/g, '');
    if (!target || target === '~') target = '.';
    else if (target.startsWith('~/')) target = target.slice(2);
    else if (!target.startsWith('/') && cwdRef.current) {
      const base = cwdRef.current.endsWith('/') ? cwdRef.current.slice(0, -1) : cwdRef.current;
      target = `${base}/${target}`;
    }
    try {
      const resolved = await window.deskVault.sftp.realpath(tabId, target);
      if (resolved) {
        cwdRef.current = resolved;
        setSyncedSftpPath(resolved);
      }
    } catch {
      // ignore invalid cd targets
    }
  };

  useEffect(() => {
    const container = termContainerRef.current;
    if (!container) return;

    const term = new Terminal({
      cursorBlink: true,
      fontSize,
      fontFamily: '"Cascadia Code", Consolas, "Courier New", monospace',
      theme: TERMINAL_THEMES[themeKey]?.theme || TERMINAL_THEMES.finalshell.theme,
    });
    const fitAddon = new FitAddon();
    const searchAddon = new SearchAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(searchAddon);
    term.loadAddon(new WebLinksAddon());
    term.open(container);
    fitAddon.fit();

    termRef.current = term;
    fitRef.current = fitAddon;
    searchRef.current = searchAddon;
    logBufRef.current = [];

    // Selection auto-copy (FinalShell / Xshell style)
    const selDispose = term.onSelectionChange(() => {
      if (!quickCopyPasteRef.current) return;
      const sel = term.getSelection();
      if (sel) {
        navigator.clipboard.writeText(sel).catch(() => {});
      }
    });

    const dataDispose = term.onData((data) => {
      // Safe Guard: intercept Enter on dangerous production commands BEFORE sending \r
      if (safeGuardActive && (data === '\r' || data === '\n')) {
        const curCmd = lineBufferRef.current.trim();
        if (curCmd && DANGEROUS_CMD_RE.test(curCmd)) {
          setPendingDangerCmd(curCmd);
          return;
        }
      }

      sendInputRef.current(tabId, data);

      // Lightweight local command tracking for History & SFTP directory auto-follow
      for (const ch of data) {
        if (ch === '\r' || ch === '\n') {
          const cmd = lineBufferRef.current.trim();
          lineBufferRef.current = '';
          if (cmd) {
            setCmdHistory((prev) => [cmd, ...prev.filter((x) => x !== cmd)].slice(0, 60));
            const cdMatch = cmd.match(/^cd(?:\s+(.+))?$/);
            if (cdMatch) {
              const target = cdMatch[1] ? cdMatch[1].split(/[;&|]/)[0].trim() : '~';
              window.setTimeout(() => syncRemoteCwdAfterCd(target), 260);
            }
          }
        } else if (ch === '\u007f' || ch === '\b') {
          lineBufferRef.current = lineBufferRef.current.slice(0, -1);
        } else if (ch === '\u0003' || ch === '\u0015') {
          lineBufferRef.current = '';
        } else if (ch >= ' ') {
          lineBufferRef.current += ch;
        }
      }
    });

    const unsubData = window.deskVault.ssh.onData((payload) => {
      if (payload.tabId === tabId) {
        term.write(payload.data);
        logBufRef.current.push(payload.data);
        if (logBufRef.current.length > 6000) logBufRef.current.shift();
      }
    });

    const unsubStatus = window.deskVault.ssh.onStatus((payload) => {
      if (payload.tabId !== tabId) return;
      setStatus(payload.status);
      setStatusMsg(payload.message || '');
      if (payload.status === 'connected') {
        hadConnectedRef.current = true;
        setReconnectIn(null);
      } else if (payload.status === 'error' && payload.message) {
        term.writeln(`\r\n\x1b[31m[错误] ${payload.message}\x1b[0m`);
        if (autoReconnect && hadConnectedRef.current) setReconnectIn(5);
      } else if (payload.status === 'disconnected' && payload.message) {
        term.writeln(`\r\n\x1b[33m[${payload.message}]\x1b[0m`);
        if (autoReconnect && hadConnectedRef.current) setReconnectIn(5);
      }
    });

    const ro = new ResizeObserver(() => {
      try {
        fitAddon.fit();
        window.deskVault.ssh.resize(tabId, term.cols, term.rows).catch(() => {});
      } catch {
        // ignore
      }
    });
    ro.observe(container);

    term.writeln(`\x1b[36m正在连接 SSH ${entry.name} ...\x1b[0m`);
    window.deskVault.ssh.open(tabId, entry.id, term.cols || 100, term.rows || 30, quick).catch((err) => {
      setStatus('error');
      setStatusMsg(err instanceof Error ? err.message : String(err));
    });

    return () => {
      ro.disconnect();
      selDispose.dispose();
      dataDispose.dispose();
      unsubData();
      unsubStatus();
      window.deskVault.ssh.close(tabId).catch(() => {});
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [tabId, entry.id, entry.host, entry.port, connectSeq]);

  useEffect(() => {
    if (reconnectIn === null) return;
    if (reconnectIn <= 0) {
      setReconnectIn(null);
      setConnectSeq((n) => n + 1);
      return;
    }
    const t = window.setTimeout(() => setReconnectIn((c) => (c !== null ? c - 1 : null)), 1000);
    return () => window.clearTimeout(t);
  }, [reconnectIn]);

  useEffect(() => {
    if (termRef.current && fitRef.current) {
      termRef.current.options.fontSize = fontSize;
      termRef.current.options.theme = TERMINAL_THEMES[themeKey]?.theme || TERMINAL_THEMES.finalshell.theme;
      try {
        fitRef.current.fit();
        window.deskVault.ssh.resize(tabId, termRef.current.cols, termRef.current.rows).catch(() => {});
      } catch {
        // ignore
      }
    }
  }, [fontSize, themeKey, tabId, visible, showMonitor, showBottomSftp, bottomHeight, rightDrawer]);

  const handleRightClickTerminal = async (e: React.MouseEvent) => {
    if (!quickCopyPaste) return;
    e.preventDefault();
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        sendInputRef.current(tabId, text);
        termRef.current?.focus();
      }
    } catch {
      // ignore clipboard errors
    }
  };

  const startDragBottomResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = bottomHeight;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(130, Math.min(480, startH + (startY - ev.clientY)));
      setBottomHeight(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleAddSnippet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSnipName.trim() || !newSnipCmd.trim()) return;
    await window.deskVault.snippet.save({
      name: newSnipName.trim(),
      category: newSnipCat.trim() || '常用',
      command: newSnipCmd,
    });
    setNewSnipName('');
    setNewSnipCmd('');
    setAddingSnip(false);
    onSnippetsChanged();
  };

  const isConnected = status === 'connected';

  return (
    <div
      className="h-full w-full flex flex-col bg-[#0b101b]"
      onKeyDown={(e) => {
        if (e.ctrlKey && e.key.toLowerCase() === 'f') {
          e.preventDefault();
          setShowSearch(true);
        }
      }}
    >
      {/* FinalShell-style Top Toolbar */}
      <div className="h-8 px-2.5 flex items-center justify-between border-b border-slate-800 bg-slate-900/95 text-xs shrink-0 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <TerminalIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="font-medium text-slate-200 truncate">{entry.name}</span>
          {entry.config.jumpEntryId && (
            <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 text-[10px] shrink-0">跳板</span>
          )}
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${
              isConnected
                ? 'bg-emerald-500/15 text-emerald-300'
                : status === 'connecting'
                  ? 'bg-amber-500/15 text-amber-300'
                  : 'bg-rose-500/15 text-rose-300'
            }`}
          >
            {isConnected ? '已连接' : status === 'connecting' ? '连接中' : status === 'error' ? '失败' : '已断开'}
          </span>
          {statusMsg && !isConnected && <span className="text-slate-400 truncate">{statusMsg}</span>}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => setShowMonitor((v) => !v)}
            title="显示/隐藏左侧服务器实时监控面板"
            className={`px-2 py-1 rounded flex items-center gap-1 ${
              showMonitor ? 'bg-sky-600/25 text-sky-300' : 'hover:bg-slate-800 text-slate-400'
            }`}
          >
            <Activity className="w-3 h-3" />
            <span>监控</span>
          </button>

          <button
            onClick={() => setShowBottomSftp((v) => !v)}
            title="显示/隐藏底部联动文件管理面板"
            className={`px-2 py-1 rounded flex items-center gap-1 ${
              showBottomSftp ? 'bg-amber-500/20 text-amber-300' : 'hover:bg-slate-800 text-slate-400'
            }`}
          >
            <FolderOpen className="w-3 h-3" />
            <span>文件</span>
          </button>

          <button
            onClick={() => setRightDrawer((d) => (d === 'snippets' ? 'none' : 'snippets'))}
            className={`px-2 py-1 rounded flex items-center gap-1 ${
              rightDrawer === 'snippets' ? 'bg-sky-600/25 text-sky-300' : 'hover:bg-slate-800 text-slate-300'
            }`}
          >
            <Code2 className="w-3 h-3" />
            <span>命令</span>
          </button>

          <button
            onClick={() => setRightDrawer((d) => (d === 'history' ? 'none' : 'history'))}
            title="查看本次会话历史命令"
            className={`px-1.5 py-1 rounded flex items-center gap-1 ${
              rightDrawer === 'history' ? 'bg-sky-600/25 text-sky-300' : 'hover:bg-slate-800 text-slate-300'
            }`}
          >
            <History className="w-3 h-3" />
          </button>

          <button
            onClick={onToggleBroadcast}
            title="开启后，在此终端输入或执行命令将同步广播到所有广播组 SSH 终端"
            className={`px-2 py-1 rounded flex items-center gap-1 ${
              broadcastEnabled
                ? 'bg-rose-500/25 text-rose-300 ring-1 ring-rose-500/50'
                : 'hover:bg-slate-800 text-slate-300'
            }`}
          >
            <Radio className="w-3 h-3" />
            <span>{broadcastEnabled ? '广播中' : '广播'}</span>
          </button>

          <button
            onClick={() => setShowSearch((v) => !v)}
            title="终端内查找 (Ctrl+F)"
            className={`p-1 rounded ${showSearch ? 'bg-sky-600/25 text-sky-300' : 'hover:bg-slate-800 text-slate-300'}`}
          >
            <Search className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => {
              const clean = logBufRef.current.join('').replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
              window.deskVault.ssh.exportLog(entry.name, clean).catch(() => {});
            }}
            title="导出本次终端输出日志 (.log)"
            className="p-1 rounded hover:bg-slate-800 text-slate-300"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => setQuickCopyPaste((v) => !v)}
            title="选中文字自动复制 + 右键自动粘贴"
            className={`p-1 rounded ${quickCopyPaste ? 'text-emerald-400 bg-emerald-500/15' : 'text-slate-500 hover:bg-slate-800'}`}
          >
            <MousePointerClick className="w-3.5 h-3.5" />
          </button>

          <div className="flex items-center gap-0.5 bg-slate-950 border border-slate-800 rounded px-1">
            <Palette className="w-3 h-3 text-slate-400" />
            <select
              value={themeKey}
              onChange={(e) => {
                setThemeKey(e.target.value);
                onSettingsUpdated?.({ terminalTheme: e.target.value });
              }}
              title="切换终端配色主题"
              className="bg-transparent text-[11px] text-slate-300 py-0.5 focus:outline-none"
            >
              {Object.entries(TERMINAL_THEMES).map(([k, v]) => (
                <option key={k} value={k} className="bg-slate-900">
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          <button
            onClick={() =>
              setFontSize((s) => {
                const n = Math.max(10, s - 1);
                onSettingsUpdated?.({ terminalFontSize: n });
                return n;
              })
            }
            className="p-1 rounded hover:bg-slate-800 text-slate-300"
          >
            <Minus className="w-3 h-3" />
          </button>
          <span className="text-[11px] text-slate-400 w-5 text-center">{fontSize}</span>
          <button
            onClick={() =>
              setFontSize((s) => {
                const n = Math.min(24, s + 1);
                onSettingsUpdated?.({ terminalFontSize: n });
                return n;
              })
            }
            className="p-1 rounded hover:bg-slate-800 text-slate-300"
          >
            <Plus className="w-3 h-3" />
          </button>

          {!isPopout && !quick && (
            <button
              onClick={() => window.deskVault.window.popout(entry.id)}
              title="在独立窗口打开"
              className="p-1 rounded hover:bg-slate-800 text-slate-300"
            >
              <PictureInPicture2 className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            onClick={() => setConnectSeq((n) => n + 1)}
            title="重新连接"
            className="p-1 rounded hover:bg-slate-800 text-slate-300"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Main 3-in-1 Workbench Body */}
      {showSearch && (
        <div className="px-3 py-1.5 border-b border-slate-800 bg-slate-900 flex items-center gap-2 text-xs shrink-0">
          <input
            autoFocus
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (e.target.value) searchRef.current?.findNext(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') searchRef.current?.findNext(searchQuery);
              if (e.key === 'Escape') setShowSearch(false);
            }}
            placeholder="在终端历史输出中搜索..."
            className="w-64 rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-slate-100 focus:outline-none focus:border-sky-500"
          />
          <button
            onClick={() => searchRef.current?.findPrevious(searchQuery)}
            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            上一个
          </button>
          <button
            onClick={() => searchRef.current?.findNext(searchQuery)}
            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            下一个
          </button>
          <button onClick={() => setShowSearch(false)} className="ml-auto p-0.5 text-slate-400 hover:text-slate-200">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Safe Guard & Auto-Reconnect Banners */}
      {pendingDangerCmd && (
        <div className="px-3 py-2 border-b border-rose-500/50 bg-rose-950/90 text-rose-100 flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="font-semibold shrink-0">高危命令拦截保护：</span>
            <code className="px-1.5 py-0.5 rounded bg-black/40 font-mono text-rose-200 truncate">{pendingDangerCmd}</code>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                setPendingDangerCmd(null);
                lineBufferRef.current = '';
                sendInputRef.current(tabId, '\u0003');
                termRef.current?.focus();
              }}
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
            >
              取消 (Ctrl+C)
            </button>
            <button
              onClick={() => {
                setPendingDangerCmd(null);
                lineBufferRef.current = '';
                sendInputRef.current(tabId, '\r');
                termRef.current?.focus();
              }}
              className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-semibold"
            >
              确认执行
            </button>
          </div>
        </div>
      )}

      {reconnectIn !== null && (
        <div className="px-3 py-1.5 border-b border-amber-500/40 bg-amber-950/70 text-amber-200 flex items-center justify-between text-xs shrink-0">
          <span>检测到连接中断，将于 {reconnectIn} 秒后自动重连...</span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setReconnectIn(null);
                setConnectSeq((n) => n + 1);
              }}
              className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-500 text-white font-medium"
            >
              立即重连
            </button>
            <button onClick={() => setReconnectIn(null)} className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">
              取消
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        {/* Left: Real-Time Server Monitor + Docker Panel */}
        {showMonitor && (
          <ServerMonitorPanel
            tabId={tabId}
            connected={isConnected}
            onRunInTerminal={(cmd) => {
              sendInputRef.current(tabId, `${cmd}\n`);
              termRef.current?.focus();
            }}
          />
        )}

        {/* Center: Terminal (Top) + Docked SFTP File Manager (Bottom) */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          <div className="flex-1 min-h-0 w-full relative overflow-hidden">
            {appSettings?.terminalBgImage && (
              <div
                className="absolute inset-0 bg-cover bg-center pointer-events-none"
                style={{
                  backgroundImage: `url("${appSettings.terminalBgImage}")`,
                  opacity: appSettings.terminalBgOpacity ?? 0.18,
                }}
              />
            )}
            <div
              ref={termContainerRef}
              onContextMenu={handleRightClickTerminal}
              className="relative z-10 h-full w-full overflow-hidden"
            />
          </div>

          {showBottomSftp && isConnected && (
            <>
              <div
                onMouseDown={startDragBottomResize}
                title="拖动调整文件管理面板高度"
                className="h-1.5 bg-slate-800/80 hover:bg-sky-500/70 cursor-row-resize shrink-0 transition-colors"
              />
              <div style={{ height: `${bottomHeight}px` }} className="shrink-0 min-h-[120px] w-full">
                <SftpSessionView
                  tabId={tabId}
                  entry={entry}
                  compact
                  sharedConnection
                  externalPath={syncedSftpPath}
                  followTerminal={followCwd}
                  onToggleFollowTerminal={() => setFollowCwd((v) => !v)}
                  onCdTerminal={(remotePath) => {
                    const escaped = remotePath.replace(/'/g, "'\\''");
                    cwdRef.current = remotePath;
                    sendInputRef.current(tabId, `cd '${escaped}'\n`);
                    termRef.current?.focus();
                  }}
                  onPathChange={(p) => {
                    cwdRef.current = p;
                  }}
                />
              </div>
            </>
          )}
        </div>

        {/* Right: Snippets / Command History Drawer */}
        {rightDrawer !== 'none' && (
          <div className="w-64 border-l border-slate-800 bg-slate-900/95 shrink-0 h-full flex flex-col text-xs">
            <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between">
              <span className="font-semibold text-slate-200">
                {rightDrawer === 'snippets' ? '快捷命令片段' : '本次命令历史'}
              </span>
              {rightDrawer === 'snippets' && (
                <button
                  onClick={() => setAddingSnip((v) => !v)}
                  className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px]"
                >
                  {addingSnip ? '收起' : '+ 新增'}
                </button>
              )}
            </div>

            {rightDrawer === 'snippets' ? (
              <>
                {addingSnip && (
                  <form onSubmit={handleAddSnippet} className="p-2.5 border-b border-slate-800 space-y-2 bg-slate-950/60">
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        value={newSnipName}
                        onChange={(e) => setNewSnipName(e.target.value)}
                        placeholder="名称"
                        className="rounded bg-slate-900 border border-slate-700 px-2 py-1"
                      />
                      <input
                        value={newSnipCat}
                        onChange={(e) => setNewSnipCat(e.target.value)}
                        placeholder="分类"
                        className="rounded bg-slate-900 border border-slate-700 px-2 py-1"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={newSnipCmd}
                      onChange={(e) => setNewSnipCmd(e.target.value)}
                      placeholder="输入 Shell 命令..."
                      className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 font-mono text-[11px]"
                    />
                    <button type="submit" className="w-full py-1 rounded bg-sky-600 text-white font-medium">
                      保存命令片段
                    </button>
                  </form>
                )}

                <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
                  {snippets.map((s) => (
                    <div
                      key={s.id}
                      className="p-2 rounded-lg border border-slate-800 bg-slate-950/70 hover:border-sky-500/50 group space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-medium text-slate-200 truncate">{s.name}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => {
                              sendInputRef.current(tabId, `${s.command}\n`);
                              termRef.current?.focus();
                            }}
                            title={broadcastEnabled ? '广播执行到所有广播组终端' : '在当前终端执行'}
                            className="p-1 rounded bg-sky-600/20 hover:bg-sky-600 text-sky-300 hover:text-white"
                          >
                            <Play className="w-3 h-3" />
                          </button>
                          <button
                            onClick={async () => {
                              await window.deskVault.snippet.delete(s.id);
                              onSnippetsChanged();
                            }}
                            className="p-1 rounded hover:bg-rose-600/20 text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 break-all bg-slate-900/90 px-1.5 py-1 rounded">
                        {s.command}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {cmdHistory.map((cmd, idx) => (
                  <button
                    key={`${cmd}-${idx}`}
                    onClick={() => {
                      sendInputRef.current(tabId, `${cmd}\n`);
                      termRef.current?.focus();
                    }}
                    title="点击再次执行"
                    className="w-full text-left px-2 py-1.5 rounded border border-slate-800 bg-slate-950/70 hover:border-sky-500/50 font-mono text-[11px] text-slate-300 truncate"
                  >
                    {cmd}
                  </button>
                ))}
                {cmdHistory.length === 0 && (
                  <div className="py-8 text-center text-slate-500">在终端输入命令后，历史记录会显示在这里。</div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
