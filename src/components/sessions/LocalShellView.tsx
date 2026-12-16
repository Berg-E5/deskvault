import React, { useEffect, useRef, useState } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import { Download, RefreshCw, Search, TerminalSquare, X } from 'lucide-react';
import { LocalShellType } from '../../../shared/types';

interface LocalShellViewProps {
  tabId: string;
  shellType: LocalShellType;
  visible: boolean;
}

const SHELL_LABELS: Record<LocalShellType, string> = {
  powershell: 'PowerShell',
  cmd: 'CMD 命令提示符',
  wsl: 'WSL (Linux)',
  gitbash: 'Git Bash',
};

export const LocalShellView: React.FC<LocalShellViewProps> = ({ tabId, shellType, visible }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const logBufRef = useRef<string[]>([]);

  const [exited, setExited] = useState(false);
  const [seq, setSeq] = useState(0);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setExited(false);
    logBufRef.current = [];

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 14,
      fontFamily: '"Cascadia Code", Consolas, "Courier New", monospace',
      theme: {
        background: '#0c111d',
        foreground: '#e2e8f0',
        cursor: '#38bdf8',
        selectionBackground: 'rgba(56,189,248,0.35)',
      },
    });
    const fitAddon = new FitAddon();
    const searchAddon = new SearchAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(searchAddon);
    term.loadAddon(new WebLinksAddon());
    term.open(el);
    fitAddon.fit();

    termRef.current = term;
    fitRef.current = fitAddon;
    searchRef.current = searchAddon;

    const selDispose = term.onSelectionChange(() => {
      const s = term.getSelection();
      if (s) navigator.clipboard.writeText(s).catch(() => {});
    });

    const dataDispose = term.onData((d) => {
      window.deskVault.localShell.write(tabId, d).catch(() => {});
    });

    const unsubData = window.deskVault.localShell.onData((p) => {
      if (p.tabId === tabId) {
        term.write(p.data);
        logBufRef.current.push(p.data);
        if (logBufRef.current.length > 4000) logBufRef.current.shift();
      }
    });

    const unsubExit = window.deskVault.localShell.onExit((p) => {
      if (p.tabId === tabId) {
        setExited(true);
        term.writeln('\r\n\x1b[33m[本地终端进程已退出]\x1b[0m');
      }
    });

    const ro = new ResizeObserver(() => {
      try {
        fitAddon.fit();
        window.deskVault.localShell.resize(tabId, term.cols, term.rows).catch(() => {});
      } catch {
        // ignore
      }
    });
    ro.observe(el);

    window.deskVault.localShell.open(tabId, shellType, term.cols || 100, term.rows || 30).catch((err) => {
      term.writeln(`\x1b[31m启动本地终端失败: ${err instanceof Error ? err.message : String(err)}\x1b[0m`);
    });

    return () => {
      ro.disconnect();
      selDispose.dispose();
      dataDispose.dispose();
      unsubData();
      unsubExit();
      window.deskVault.localShell.close(tabId).catch(() => {});
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
      searchRef.current = null;
    };
  }, [tabId, shellType, seq]);

  useEffect(() => {
    if (visible && fitRef.current && termRef.current) {
      try {
        fitRef.current.fit();
        window.deskVault.localShell.resize(tabId, termRef.current.cols, termRef.current.rows).catch(() => {});
      } catch {
        // ignore
      }
    }
  }, [visible, tabId]);

  const handleExportLog = async () => {
    const clean = logBufRef.current.join('').replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
    await window.deskVault.ssh.exportLog(`local-${shellType}`, clean);
  };

  return (
    <div
      className="h-full w-full flex flex-col bg-[#0c111d]"
      onKeyDown={(e) => {
        if (e.ctrlKey && e.key.toLowerCase() === 'f') {
          e.preventDefault();
          setShowSearch(true);
        }
      }}
    >
      <div className="h-8 px-2.5 flex items-center justify-between border-b border-slate-800 bg-slate-900/95 text-xs shrink-0">
        <div className="flex items-center gap-2">
          <TerminalSquare className="w-3.5 h-3.5 text-sky-400" />
          <span className="font-medium text-slate-200">本地终端 · {SHELL_LABELS[shellType]}</span>
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] ${
              exited ? 'bg-amber-500/15 text-amber-300' : 'bg-emerald-500/15 text-emerald-300'
            }`}
          >
            {exited ? '已退出' : '运行中'}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setShowSearch((v) => !v)}
            title="搜索终端输出 (Ctrl+F)"
            className="p-1 rounded hover:bg-slate-800 text-slate-300"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
          <button onClick={handleExportLog} title="导出终端日志" className="p-1 rounded hover:bg-slate-800 text-slate-300">
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setSeq((n) => n + 1)}
            title="重启终端"
            className="px-2 py-0.5 rounded hover:bg-slate-800 text-slate-300 flex items-center gap-1"
          >
            <RefreshCw className="w-3 h-3" />
            <span>重启</span>
          </button>
        </div>
      </div>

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
            placeholder="搜索终端内容..."
            className="w-60 rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-slate-100 focus:outline-none focus:border-sky-500"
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

      <div
        ref={containerRef}
        onContextMenu={async (e) => {
          e.preventDefault();
          try {
            const text = await navigator.clipboard.readText();
            if (text) window.deskVault.localShell.write(tabId, text).catch(() => {});
          } catch {
            // ignore
          }
        }}
        className="flex-1 min-h-0 w-full overflow-hidden"
      />
    </div>
  );
};
