import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ExternalLink, Keyboard, Maximize, Monitor, PictureInPicture2, RefreshCw, Unplug } from 'lucide-react';
import { QuickConnectRequest, RdpBounds, SessionEntry } from '../../../shared/types';

interface RdpSessionViewProps {
  tabId: string;
  entry: SessionEntry;
  visible: boolean;
  quick?: QuickConnectRequest;
  isPopout?: boolean;
  onStatusChange?: (status: string) => void;
}

export const RdpSessionView: React.FC<RdpSessionViewProps> = ({
  tabId,
  entry,
  visible,
  quick,
  isPopout,
  onStatusChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<'connecting' | 'connected' | 'disconnected' | 'error'>('connecting');
  const [message, setMessage] = useState('正在启动原生 RDP 引擎...');
  const [connectSeq, setConnectSeq] = useState(0);
  const [resPreset, setResPreset] = useState<'auto' | '1920x1080' | '2560x1440' | '1280x720'>('auto');
  const [reconnectIn, setReconnectIn] = useState<number | null>(null);
  const manualDisconnectRef = useRef(false);
  const hadConnectedRef = useRef(false);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  const computeBounds = useCallback((): RdpBounds => {
    const el = containerRef.current;
    if (!el) {
      return { x: 0, y: 0, width: 800, height: 600, visible: false, resizeRemote: resPreset === 'auto' && entry.config.dynamicResize !== false };
    }
    const r = el.getBoundingClientRect();
    return {
      x: Math.round(r.left),
      y: Math.round(r.top),
      width: Math.max(100, Math.round(r.width)),
      height: Math.max(100, Math.round(r.height)),
      visible: visibleRef.current && r.width > 20 && r.height > 20,
      resizeRemote: resPreset === 'auto' && entry.config.dynamicResize !== false,
    };
  }, [entry.config.dynamicResize, resPreset]);

  useEffect(() => {
    const unsub = window.deskVault.rdp.onEvent((payload) => {
      if (payload.tabId !== tabId) return;
      if (payload.event === 'connecting') {
        setStatus('connecting');
        setMessage(`正在连接 ${entry.name}...`);
        onStatusChange?.('connecting');
      } else if (payload.event === 'connected' || payload.event === 'login_complete') {
        hadConnectedRef.current = true;
        manualDisconnectRef.current = false;
        setReconnectIn(null);
        setStatus('connected');
        setMessage('');
        onStatusChange?.('connected');
      } else if (payload.event === 'disconnected') {
        setStatus('disconnected');
        setMessage(payload.reason || '远程桌面已断开');
        onStatusChange?.('disconnected');
        if (
          !manualDisconnectRef.current &&
          hadConnectedRef.current &&
          entry.config.autoReconnect !== false &&
          payload.code !== 1 &&
          payload.code !== 2
        ) {
          setReconnectIn(5);
        }
      } else if (payload.event === 'error') {
        setStatus('error');
        setMessage(payload.message || 'RDP 连接失败');
        onStatusChange?.('error');
      }
    });
    return () => unsub();
  }, [tabId, entry.host, entry.port, onStatusChange]);

  useEffect(() => {
    let active = true;
    setStatus('connecting');
    setMessage(
      entry.config.sshTunnelEntryId
        ? `正在通过 SSH 隧道连接 ${entry.name}...`
        : `正在连接 ${entry.name}...`,
    );

    const timer = window.setTimeout(() => {
      if (!active) return;
      const bounds = computeBounds();
      window.deskVault.rdp.start(tabId, entry.id, bounds, quick).catch((err) => {
        if (!active) return;
        setStatus('error');
        setMessage(err instanceof Error ? err.message : String(err));
      });
    }, 60);

    return () => {
      active = false;
      window.clearTimeout(timer);
      window.deskVault.rdp.close(tabId).catch(() => {});
    };
  }, [tabId, entry.id, entry.host, entry.port, entry.config.sshTunnelEntryId, connectSeq]);

  useEffect(() => {
    const sync = () => {
      window.deskVault.rdp.bounds(tabId, computeBounds()).catch(() => {});
    };
    sync();
    const el = containerRef.current;
    const ro = el ? new ResizeObserver(() => sync()) : null;
    if (el && ro) ro.observe(el);
    window.addEventListener('resize', sync);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', sync);
    };
  }, [tabId, visible, computeBounds]);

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

  const handleDisconnect = () => {
    manualDisconnectRef.current = true;
    setReconnectIn(null);
    window.deskVault.rdp.close(tabId).catch(() => {});
    setStatus('disconnected');
    setMessage('已主动断开连接');
  };

  const handleResChange = (val: 'auto' | '1920x1080' | '2560x1440' | '1280x720') => {
    setResPreset(val);
    if (val === 'auto') {
      const b = computeBounds();
      const dpr = window.devicePixelRatio || 1;
      window.deskVault.rdp.setResolution(tabId, Math.round(b.width * dpr), Math.round(b.height * dpr)).catch(() => {});
    } else {
      const [w, h] = val.split('x').map(Number);
      window.deskVault.rdp.setResolution(tabId, w, h).catch(() => {});
    }
  };

  return (
    <div className="h-full w-full flex flex-col bg-slate-950">
      <div className="h-8 px-2.5 flex items-center justify-between border-b border-slate-800 bg-slate-900/90 text-xs shrink-0 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Monitor className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="font-medium text-slate-200 truncate">{entry.name}</span>
          {entry.config.gatewayEnabled && entry.config.gatewayHost && (
            <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 text-[10px] shrink-0">网关</span>
          )}
          {entry.config.sshTunnelEntryId && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] shrink-0">隧道</span>
          )}
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${
              status === 'connected'
                ? 'bg-emerald-500/15 text-emerald-300'
                : status === 'connecting'
                  ? 'bg-amber-500/15 text-amber-300'
                  : 'bg-rose-500/15 text-rose-300'
            }`}
          >
            {status === 'connected' ? '已连接' : status === 'connecting' ? '连接中' : status === 'error' ? '错误' : '已断开'}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {status === 'connected' && (
            <>
              <select
                value={resPreset}
                onChange={(e) => handleResChange(e.target.value as typeof resPreset)}
                title="远程桌面分辨率预设"
                className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-slate-300 focus:outline-none"
              >
                <option value="auto">自适应分辨率</option>
                <option value="1920x1080">1920×1080</option>
                <option value="2560x1440">2560×1440</option>
                <option value="1280x720">1280×720</option>
              </select>

              <select
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) {
                    window.deskVault.rdp.sendKeys(tabId, e.target.value).catch(() => {});
                    e.target.value = '';
                  }
                }}
                title="发送组合键到远程桌面"
                className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-slate-300 focus:outline-none"
              >
                <option value="">发送快捷键...</option>
                <option value="ctrl-alt-del">Ctrl+Alt+Del</option>
                <option value="win-r">Win+R (运行)</option>
                <option value="win-d">Win+D (桌面)</option>
                <option value="alt-tab">Alt+Tab</option>
              </select>

              <button
                onClick={() => window.deskVault.rdp.sendKeys(tabId, 'ctrl-alt-del').catch(() => {})}
                title="快速发送 Ctrl+Alt+Del"
                className="p-1 rounded hover:bg-slate-800 text-slate-300"
              >
                <Keyboard className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={async (e) => {
                  try {
                    const res = await window.deskVault.rdp.screenshot(tabId, e.shiftKey);
                    if (res.savedPath) setMessage(`截图已保存：${res.savedPath}`);
                  } catch {
                    // ignore
                  }
                }}
                title="一键截图复制到剪贴板（按住 Shift 点击可另存为 PNG）"
                className="p-1 rounded hover:bg-slate-800 text-slate-300"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={() => window.deskVault.rdp.fullscreen(tabId, true).catch(() => {})}
                title="进入全屏模式"
                className="px-1.5 py-1 rounded hover:bg-slate-800 text-slate-300 flex items-center gap-1"
              >
                <Maximize className="w-3 h-3" />
                <span>全屏</span>
              </button>
            </>
          )}

          {!isPopout && !quick && (
            <button
              onClick={() => window.deskVault.window.popout(entry.id)}
              title="在独立窗口中打开（适合双屏）"
              className="p-1 rounded hover:bg-slate-800 text-slate-300"
            >
              <PictureInPicture2 className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            onClick={() => setConnectSeq((n) => n + 1)}
            title="重新连接"
            className="px-2 py-1 rounded hover:bg-slate-800 text-slate-300 flex items-center gap-1"
          >
            <RefreshCw className="w-3 h-3" />
            <span>重连</span>
          </button>
          <button
            onClick={handleDisconnect}
            title="断开"
            className="px-2 py-1 rounded hover:bg-slate-800 text-slate-300 flex items-center gap-1"
          >
            <Unplug className="w-3 h-3" />
          </button>
          {!quick && (
            <button
              onClick={() => window.deskVault.rdp.launchExternalMstsc(entry.id)}
              title="使用系统独立 mstsc.exe 打开"
              className="px-2 py-1 rounded hover:bg-slate-800 text-sky-300 flex items-center gap-1"
            >
              <ExternalLink className="w-3 h-3" />
              <span>mstsc</span>
            </button>
          )}
        </div>
      </div>

      <div
        ref={containerRef}
        onClick={() => window.deskVault.rdp.focus(tabId).catch(() => {})}
        className="flex-1 relative bg-slate-950 overflow-hidden"
      >
        {status !== 'connected' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-950/95">
            <Monitor className="w-10 h-10 text-slate-600 mb-3" />
            <div className="text-sm font-medium text-slate-200">{entry.name}</div>
            <div className="text-xs text-slate-400 mt-1 max-w-md">{message}</div>
            {reconnectIn !== null && (
              <div className="mt-2 px-3 py-1 rounded-full bg-amber-500/15 text-amber-300 text-xs flex items-center gap-2">
                <span>网络中断，{reconnectIn} 秒后自动重连...</span>
                <button onClick={() => setReconnectIn(null)} className="underline text-amber-200">
                  取消
                </button>
              </div>
            )}
            {(status === 'disconnected' || status === 'error') && (
              <div className="flex items-center gap-2 mt-4">
                <button
                  onClick={() => setConnectSeq((n) => n + 1)}
                  className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white"
                >
                  重新连接
                </button>
                {!quick && (
                  <button
                    onClick={() => window.deskVault.rdp.launchExternalMstsc(entry.id)}
                    className="px-3.5 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs text-slate-300"
                  >
                    用外部 mstsc 打开
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
