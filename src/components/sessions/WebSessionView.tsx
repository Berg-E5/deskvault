import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Eraser, Globe, KeyRound, RefreshCw, Shield } from 'lucide-react';
import { SessionEntry } from '../../../shared/types';

interface WebSessionViewProps {
  entry: SessionEntry;
}

interface ElectronWebviewElement extends HTMLElement {
  src: string;
  reload: () => void;
  goBack: () => void;
  goForward: () => void;
  loadURL: (url: string) => void;
  executeJavaScript: (code: string) => Promise<unknown>;
  getURL: () => string;
}

export const WebSessionView: React.FC<WebSessionViewProps> = ({ entry }) => {
  const webviewRef = useRef<ElectronWebviewElement | null>(null);
  const initialUrl = entry.url
    ? entry.url.includes('://')
      ? entry.url
      : `https://${entry.url}`
    : entry.host
      ? `https://${entry.host}${entry.port && entry.port !== 443 ? `:${entry.port}` : ''}`
      : 'about:blank';

  const partition =
    entry.config.isolatedSession !== false ? `persist:deskvault-entry-${entry.id}` : 'persist:deskvault-shared';

  const [ready, setReady] = useState(false);
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    window.deskVault.web
      .configure({
        entryId: entry.id,
        partition,
        proxyRules: entry.config.proxyRules,
        ignoreCertErrors: entry.config.ignoreCertErrors,
      })
      .then(() => {
        if (active) setReady(true);
      })
      .catch(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, [entry.id, partition, entry.config.proxyRules, entry.config.ignoreCertErrors]);

  const runAutoFill = async () => {
    const wv = webviewRef.current;
    if (!wv) return;
    try {
      const creds = await window.deskVault.web.autofillCreds(entry.id);
      if (!creds.username && !creds.password) {
        setNotice('当前会话未配置可填充的账号密码');
        return;
      }
      const uSel = JSON.stringify(entry.config.usernameSelector || '');
      const pSel = JSON.stringify(entry.config.passwordSelector || '');
      const sSel = JSON.stringify(entry.config.submitSelector || '');
      const uVal = JSON.stringify(creds.username || '');
      const pVal = JSON.stringify(creds.password || '');

      const script = `
        (function() {
          function setVal(el, val) {
            if (!el) return false;
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
            if (setter) setter.call(el, val);
            else el.value = val;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return true;
          }
          const uSel = ${uSel};
          const pSel = ${pSel};
          const sSel = ${sSel};
          const uEl = uSel ? document.querySelector(uSel) : document.querySelector('input[type="email"], input[name*="user" i], input[name*="login" i], input[name*="email" i], input[type="text"]');
          const pEl = pSel ? document.querySelector(pSel) : document.querySelector('input[type="password"]');
          let filled = 0;
          if (${uVal} && setVal(uEl, ${uVal})) filled++;
          if (${pVal} && setVal(pEl, ${pVal})) filled++;
          if (sSel && filled > 0) {
            const btn = document.querySelector(sSel);
            if (btn) btn.click();
          }
          return filled;
        })();
      `;
      const filled = await wv.executeJavaScript(script);
      setNotice(Number(filled) > 0 ? '已自动填充凭据' : '未检测到登录输入框');
      setTimeout(() => setNotice(''), 2500);
    } catch {
      setNotice('自动填充失败');
    }
  };

  useEffect(() => {
    if (!ready) return;
    const wv = webviewRef.current;
    if (!wv) return;

    const onStart = () => setLoading(true);
    const onStop = () => {
      setLoading(false);
      try {
        setUrlInput(wv.getURL());
      } catch {
        // ignore
      }
    };
    const onDomReady = () => {
      if (entry.config.autoFillEnabled) {
        setTimeout(() => runAutoFill(), 500);
      }
    };

    wv.addEventListener('did-start-loading', onStart);
    wv.addEventListener('did-stop-loading', onStop);
    wv.addEventListener('dom-ready', onDomReady);
    return () => {
      wv.removeEventListener('did-start-loading', onStart);
      wv.removeEventListener('did-stop-loading', onStop);
      wv.removeEventListener('dom-ready', onDomReady);
    };
  }, [ready]);

  const navigate = (e: React.FormEvent) => {
    e.preventDefault();
    const wv = webviewRef.current;
    if (!wv) return;
    const target = urlInput.includes('://') ? urlInput : `https://${urlInput}`;
    wv.loadURL(target);
  };

  const handleClearData = async () => {
    if (!window.confirm('确认清除该 Web 会话的 Cookie 与本地缓存？')) return;
    await window.deskVault.web.clearPartition(partition);
    webviewRef.current?.reload();
    setNotice('已清除会话缓存与 Cookie');
    setTimeout(() => setNotice(''), 2500);
  };

  return (
    <div className="h-full w-full flex flex-col bg-slate-950">
      <div className="h-9 px-2.5 flex items-center gap-1.5 border-b border-slate-800 bg-slate-900/90 text-xs shrink-0">
        <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
        <button onClick={() => webviewRef.current?.goBack()} className="p-1 rounded hover:bg-slate-800 text-slate-300">
          <ArrowLeft className="w-3.5 h-3.5" />
        </button>
        <button onClick={() => webviewRef.current?.goForward()} className="p-1 rounded hover:bg-slate-800 text-slate-300">
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
        <button onClick={() => webviewRef.current?.reload()} className="p-1 rounded hover:bg-slate-800 text-slate-300">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>

        <form onSubmit={navigate} className="flex-1 min-w-0">
          <input
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-0.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
          />
        </form>

        {entry.config.isolatedSession !== false && (
          <span
            title={`独立 Cookie 沙盒: ${partition}`}
            className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 text-[10px] flex items-center gap-1 shrink-0"
          >
            <Shield className="w-2.5 h-2.5" />
            隔离
          </span>
        )}
        {entry.config.proxyRules && (
          <span
            title={`代理: ${entry.config.proxyRules}`}
            className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] shrink-0"
          >
            代理
          </span>
        )}

        <button
          onClick={runAutoFill}
          title="将绑定/继承的账号密码自动填入当前网页"
          className="px-2 py-1 rounded hover:bg-slate-800 text-sky-300 flex items-center gap-1 shrink-0"
        >
          <KeyRound className="w-3 h-3" />
          <span>填充凭据</span>
        </button>
        <button
          onClick={handleClearData}
          title="清除该会话的 Cookie 和缓存"
          className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-rose-300 shrink-0"
        >
          <Eraser className="w-3.5 h-3.5" />
        </button>
      </div>

      {notice && (
        <div className="px-3 py-1 text-[11px] bg-sky-500/15 text-sky-300 border-b border-slate-800">{notice}</div>
      )}

      <div className="flex-1 relative bg-white">
        {ready ? (
          <webview
            ref={(el) => {
              webviewRef.current = el as ElectronWebviewElement | null;
            }}
            src={initialUrl}
            partition={partition}
            useragent={entry.config.userAgent || undefined}
            allowpopups={true}
            className="w-full h-full"
          />
        ) : (
          <div className="h-full w-full flex items-center justify-center bg-slate-950 text-xs text-slate-400">
            正在初始化独立 Web 会话环境...
          </div>
        )}
      </div>
    </div>
  );
};
