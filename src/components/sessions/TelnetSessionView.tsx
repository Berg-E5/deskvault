import React, { useEffect, useRef, useState } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { Terminal } from '@xterm/xterm';
import { Download, RadioTower, RefreshCw, Search, X } from 'lucide-react';
import { QuickConnectRequest, SessionEntry } from '../../../shared/types';

interface TelnetSessionViewProps {
  tabId: string;
  entry: SessionEntry;
  visible: boolean;
  quick?: QuickConnectRequest;
}

export const TelnetSessionView: React.FC<TelnetSessionViewProps> = ({ tabId, entry, visible, quick }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const logBufRef = useRef<string[]>([]);

  const [status, setStatus] = useState<'connecting' | 'connected' | 'disconnected' | 'error'>('connecting');
  const [msg, setMsg] = useState('');
  const [seq, setSeq] = useState(0);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    logBufRef.current = [];
    setStatus('connecting');

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 14,
      fontFamily: '"Cascadia Code", Consolas, monospace',
      theme: { background: '#0b101b', foreground: '#e2e8f0', cursor: '#f59e0b' },
    });
    const fitAddon = new FitAddon();
    const searchAddon = new SearchAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(searchAddon);
    term.open(el);
    fitAddon.fit();

    termRef.current = term;
    fitRef.current = fitAddon;
    searchRef.current = searchAddon;

    const dataDispose = term.onData((d) => {
      window.deskVault.telnet.write(tabId, d).catch(() => {});
    });

    const unsubData = window.deskVault.telnet.onData((p) => {
      if (p.tabId === tabId) {
        term.write(p.data);
        logBufRef.current.push(p.data);
      }
    });

    const unsubStatus = window.deskVault.telnet.onStatus((p) => {
      if (p.tabId !== tabId) return;
      setStatus(p.status);
      setMsg(p.message || '');
      if (p.status === 'error' && p.message) term.writeln(`\r\n\x1b[31m[错误] ${p.message}\x1b[0m`);
      if (p.status === 'disconnected' && p.message) term.writeln(`\r\n\x1b[33m[${p.message}]\x1b[0m`);
    });

    const ro = new ResizeObserver(() => {
      try {
        fitAddon.fit();
        window.deskVault.telnet.resize(tabId, term.cols, term.rows).catch(() => {});
      } catch {
        // ignore
      }
    });
    ro.observe(el);

    term.writeln(`\x1b[33m正在连接 Telnet ${entry.name} ...\x1b[0m`);
    window.deskVault.telnet.open(tabId, entry.id, term.cols || 100, term.rows || 30, quick).catch((err) => {
      setStatus('error');
      setMsg(err instanceof Error ? err.message : String(err));
    });

    return () => {
      ro.disconnect();
      dataDispose.dispose();
      unsubData();
      unsubStatus();
      window.deskVault.telnet.close(tabId).catch(() => {});
      term.dispose();
    };
  }, [tabId, entry.id, seq]);

  useEffect(() => {
    if (visible && fitRef.current && termRef.current) {
      try {
        fitRef.current.fit();
        window.deskVault.telnet.resize(tabId, termRef.current.cols, termRef.current.rows).catch(() => {});
      } catch {
        // ignore
      }
    }
  }, [visible, tabId]);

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
      <div className="h-8 px-2.5 flex items-center justify-between border-b border-slate-800 bg-slate-900/95 text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <RadioTower className="w-3.5 h-3.5 text-orange-400 shrink-0" />
          <span className="font-medium text-slate-200 truncate">{entry.name}</span>
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] ${
              status === 'connected'
                ? 'bg-emerald-500/15 text-emerald-300'
                : status === 'connecting'
                  ? 'bg-amber-500/15 text-amber-300'
                  : 'bg-rose-500/15 text-rose-300'
            }`}
          >
            {status === 'connected' ? '已连接' : status === 'connecting' ? '连接中' : '已断开'}
          </span>
          {msg && status !== 'connected' && <span className="text-slate-400 truncate">{msg}</span>}
        </div>
        <div className="flex items-center gap-1">
          <button onClick={() => setShowSearch((v) => !v)} className="p-1 rounded hover:bg-slate-800 text-slate-300">
            <Search className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() =>
              window.deskVault.ssh.exportLog(entry.name, logBufRef.current.join('').replace(/\x1b\[[0-9;]*[a-zA-Z]/g, ''))
            }
            className="p-1 rounded hover:bg-slate-800 text-slate-300"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => setSeq((n) => n + 1)} className="p-1 rounded hover:bg-slate-800 text-slate-300">
            <RefreshCw className="w-3 h-3" />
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
            placeholder="搜索终端输出..."
            className="w-60 rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-slate-100"
          />
          <button onClick={() => setShowSearch(false)} className="ml-auto text-slate-400">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div ref={containerRef} className="flex-1 min-h-0 w-full overflow-hidden" />
    </div>
  );
};
