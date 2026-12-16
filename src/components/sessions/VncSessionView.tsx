import React, { useEffect, useRef, useState } from 'react';
import { Eye, Keyboard, Maximize2, MonitorPlay, PictureInPicture2, RefreshCw } from 'lucide-react';
import { QuickConnectRequest, SessionEntry } from '../../../shared/types';

interface VncSessionViewProps {
  tabId: string;
  entry: SessionEntry;
  quick?: QuickConnectRequest;
  isPopout?: boolean;
}

interface RfbLike {
  scaleViewport: boolean;
  viewOnly: boolean;
  clipViewport: boolean;
  disconnect: () => void;
  sendCtrlAltDel: () => void;
  addEventListener: (name: string, fn: (ev: CustomEvent) => void) => void;
}

export const VncSessionView: React.FC<VncSessionViewProps> = ({ tabId, entry, quick, isPopout }) => {
  const screenRef = useRef<HTMLDivElement | null>(null);
  const rfbRef = useRef<RfbLike | null>(null);

  const [status, setStatus] = useState<'connecting' | 'connected' | 'disconnected' | 'error'>('connecting');
  const [message, setMessage] = useState('正在启动 VNC 桥接...');
  const [scaleViewport, setScaleViewport] = useState(entry.config.scaleViewport !== false);
  const [viewOnly, setViewOnly] = useState(Boolean(entry.config.viewOnly));
  const [connectSeq, setConnectSeq] = useState(0);

  useEffect(() => {
    let canceled = false;
    setStatus('connecting');
    setMessage(
      entry.config.sshTunnelEntryId
        ? `正在通过 SSH 隧道连接 VNC ${entry.name}...`
        : `正在连接 VNC ${entry.name}...`,
    );

    (async () => {
      try {
        const [{ wsUrl, password }, novncMod] = await Promise.all([
          window.deskVault.vnc.start(tabId, entry.id, quick),
          import('@novnc/novnc'),
        ]);
        if (canceled || !screenRef.current) return;

        const RFB = (novncMod.default || novncMod) as unknown as new (
          target: HTMLElement,
          url: string,
          opts?: { credentials?: { password?: string } },
        ) => RfbLike;

        screenRef.current.innerHTML = '';
        const rfb = new RFB(screenRef.current, wsUrl, {
          credentials: password ? { password } : undefined,
        });
        rfb.scaleViewport = scaleViewport;
        rfb.viewOnly = viewOnly;
        rfb.clipViewport = false;
        rfbRef.current = rfb;

        rfb.addEventListener('connect', () => {
          if (canceled) return;
          setStatus('connected');
          setMessage('');
        });

        rfb.addEventListener('disconnect', (ev) => {
          if (canceled) return;
          const clean = Boolean((ev.detail as { clean?: boolean } | undefined)?.clean);
          setStatus('disconnected');
          setMessage(clean ? 'VNC 会话已正常断开' : 'VNC 连接中断（请检查地址、端口或密码）');
        });

        rfb.addEventListener('securityfailure', (ev) => {
          if (canceled) return;
          const reason = (ev.detail as { reason?: string } | undefined)?.reason || '认证失败';
          setStatus('error');
          setMessage(`认证失败：${reason}`);
        });
      } catch (err) {
        if (canceled) return;
        setStatus('error');
        setMessage(err instanceof Error ? err.message : String(err));
      }
    })();

    return () => {
      canceled = true;
      try {
        rfbRef.current?.disconnect();
      } catch {
        // ignore
      }
      rfbRef.current = null;
      window.deskVault.vnc.close(tabId).catch(() => {});
    };
  }, [tabId, entry.id, entry.host, entry.port, entry.config.sshTunnelEntryId, connectSeq]);

  useEffect(() => {
    if (rfbRef.current) {
      rfbRef.current.scaleViewport = scaleViewport;
      rfbRef.current.viewOnly = viewOnly;
    }
  }, [scaleViewport, viewOnly]);

  return (
    <div className="h-full w-full flex flex-col bg-slate-950">
      <div className="h-8 px-2.5 flex items-center justify-between border-b border-slate-800 bg-slate-900/90 text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <MonitorPlay className="w-3.5 h-3.5 text-violet-400 shrink-0" />
          <span className="font-medium text-slate-200 truncate">{entry.name}</span>
          {entry.config.sshTunnelEntryId && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px]">隧道</span>
          )}
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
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
        <div className="flex items-center gap-1">
          <button
            onClick={() => setScaleViewport((v) => !v)}
            className={`px-2 py-1 rounded flex items-center gap-1 ${
              scaleViewport ? 'bg-sky-600/25 text-sky-300' : 'hover:bg-slate-800 text-slate-300'
            }`}
          >
            <Maximize2 className="w-3 h-3" />
            <span>自适应</span>
          </button>
          <button
            onClick={() => setViewOnly((v) => !v)}
            className={`px-2 py-1 rounded flex items-center gap-1 ${
              viewOnly ? 'bg-amber-500/25 text-amber-300' : 'hover:bg-slate-800 text-slate-300'
            }`}
          >
            <Eye className="w-3 h-3" />
            <span>只读</span>
          </button>
          <button
            onClick={() => rfbRef.current?.sendCtrlAltDel()}
            className="px-2 py-1 rounded hover:bg-slate-800 text-slate-300 flex items-center gap-1"
          >
            <Keyboard className="w-3 h-3" />
            <span>Ctrl+Alt+Del</span>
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
            className="px-2 py-1 rounded hover:bg-slate-800 text-slate-300 flex items-center gap-1"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        </div>
      </div>

      <div className="flex-1 relative overflow-hidden bg-black">
        <div ref={screenRef} className="h-full w-full" />
        {status !== 'connected' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-950/90">
            <MonitorPlay className="w-10 h-10 text-slate-600 mb-3" />
            <div className="text-sm font-medium text-slate-200">{entry.name}</div>
            <div className="text-xs text-slate-400 mt-1">{message}</div>
            {(status === 'disconnected' || status === 'error') && (
              <button
                onClick={() => setConnectSeq((n) => n + 1)}
                className="mt-4 px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white"
              >
                重新连接
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
