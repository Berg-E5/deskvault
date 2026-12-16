import React, { useMemo, useRef, useState } from 'react';
import { FileEdit, Replace, Save, Search, X } from 'lucide-react';

interface CodeEditorModalProps {
  remotePath: string;
  initialContent: string;
  saving: boolean;
  onSave: (content: string) => void;
  onClose: () => void;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function highlightCode(text: string): string {
  const lines = text.split('\n');
  return lines
    .map((line) => {
      const escaped = escapeHtml(line);
      // Full-line comments (# or // or ;)
      if (/^\s*(#|\/\/|;)/.test(line)) {
        return `<span class="text-slate-500 italic">${escaped}</span>`;
      }
      let out = escaped;
      // Strings
      out = out.replace(/(&quot;[^&]*?&quot;|'[^']*?'|"[^"]*?")/g, '<span class="text-amber-300">$1</span>');
      // Key= or Key:
      out = out.replace(/^(\s*[A-Za-z0-9_.-]+)(\s*[:=])/, '<span class="text-sky-300">$1</span>$2');
      // Keywords
      out = out.replace(
        /\b(server|location|listen|upstream|proxy_pass|root|include|if|else|fi|for|do|done|function|return|export|const|let|var|true|false|null|import|from|def|class|FROM|RUN|CMD|COPY|WORKDIR|ENV|EXPOSE)\b/g,
        '<span class="text-violet-300 font-medium">$1</span>',
      );
      // Numbers
      out = out.replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="text-emerald-300">$1</span>');
      return out || ' ';
    })
    .join('\n');
}

export const CodeEditorModal: React.FC<CodeEditorModalProps> = ({
  remotePath,
  initialContent,
  saving,
  onSave,
  onClose,
}) => {
  const [content, setContent] = useState(initialContent);
  const [showFind, setShowFind] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const preRef = useRef<HTMLPreElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  const lineCount = useMemo(() => content.split('\n').length, [content]);
  const highlightedHtml = useMemo(() => highlightCode(content), [content]);
  const dirty = content !== initialContent;

  const handleScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (preRef.current) {
      preRef.current.scrollTop = ta.scrollTop;
      preRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  };

  const findNext = () => {
    const ta = textareaRef.current;
    if (!ta || !findText) return;
    const start = ta.selectionEnd || 0;
    let idx = content.indexOf(findText, start);
    if (idx === -1) idx = content.indexOf(findText, 0);
    if (idx === -1) {
      setStatusMsg('未找到匹配项');
      return;
    }
    ta.focus();
    ta.setSelectionRange(idx, idx + findText.length);
    setStatusMsg(`已定位到第 ${content.slice(0, idx).split('\n').length} 行`);
  };

  const replaceAll = () => {
    if (!findText) return;
    const parts = content.split(findText);
    if (parts.length <= 1) {
      setStatusMsg('没有可替换的匹配项');
      return;
    }
    setContent(parts.join(replaceText));
    setStatusMsg(`已替换 ${parts.length - 1} 处`);
  };

  return (
    <div
      className="absolute inset-0 z-40 bg-slate-950 flex flex-col text-xs"
      onKeyDown={(e) => {
        if (e.ctrlKey && e.key.toLowerCase() === 's') {
          e.preventDefault();
          onSave(content);
        } else if (e.ctrlKey && e.key.toLowerCase() === 'f') {
          e.preventDefault();
          setShowFind(true);
        } else if (e.key === 'Escape' && showFind) {
          setShowFind(false);
        }
      }}
    >
      {/* Header */}
      <div className="h-9 px-3 border-b border-slate-800 bg-slate-900 flex items-center justify-between shrink-0 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <FileEdit className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="font-mono text-slate-200 truncate">{remotePath}</span>
          {dirty && <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px]">未保存</span>}
          <span className="text-[10px] text-slate-500 shrink-0">{lineCount} 行 · Ctrl+S 保存 · Ctrl+F 查找</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => setShowFind((v) => !v)}
            className={`px-2 py-1 rounded flex items-center gap-1 ${
              showFind ? 'bg-sky-600/30 text-sky-300' : 'hover:bg-slate-800 text-slate-300'
            }`}
          >
            <Search className="w-3 h-3" /> 查找/替换
          </button>
          <button
            disabled={saving}
            onClick={() => onSave(content)}
            className="px-3 py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-medium flex items-center gap-1"
          >
            <Save className="w-3 h-3" />
            <span>{saving ? '保存中...' : '保存到远程'}</span>
          </button>
          <button onClick={onClose} className="p-1 rounded hover:bg-slate-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Find & Replace Bar */}
      {showFind && (
        <div className="px-3 py-1.5 border-b border-slate-800 bg-slate-900/90 flex items-center gap-2 shrink-0">
          <input
            autoFocus
            value={findText}
            onChange={(e) => setFindText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && findNext()}
            placeholder="查找内容..."
            className="w-48 rounded bg-slate-950 border border-slate-700 px-2 py-1 text-slate-100"
          />
          <input
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            placeholder="替换为..."
            className="w-48 rounded bg-slate-950 border border-slate-700 px-2 py-1 text-slate-100"
          />
          <button onClick={findNext} className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200">
            查找下一个
          </button>
          <button
            onClick={replaceAll}
            className="px-2.5 py-1 rounded bg-amber-600/25 hover:bg-amber-600/40 text-amber-300 flex items-center gap-1"
          >
            <Replace className="w-3 h-3" /> 全部替换
          </button>
          {statusMsg && <span className="text-sky-300 text-[11px]">{statusMsg}</span>}
        </div>
      )}

      {/* Editor Body with Line Numbers + Syntax Highlight Overlay */}
      <div className="flex-1 flex min-h-0 overflow-hidden bg-[#090d16]">
        <div
          ref={gutterRef}
          className="w-12 py-3 pr-2 text-right font-mono text-[11px] leading-[1.6] text-slate-600 bg-slate-950/70 border-r border-slate-800/80 overflow-hidden select-none shrink-0"
        >
          {Array.from({ length: lineCount }, (_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>

        <div className="flex-1 relative min-w-0 overflow-hidden">
          <pre
            ref={preRef}
            aria-hidden="true"
            className="absolute inset-0 m-0 p-3 font-mono text-xs leading-[1.6] whitespace-pre overflow-hidden pointer-events-none text-slate-200"
            dangerouslySetInnerHTML={{ __html: `${highlightedHtml}\n` }}
          />
          <textarea
            ref={textareaRef}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            onScroll={handleScroll}
            onKeyDown={(e) => {
              if (e.key === 'Tab') {
                e.preventDefault();
                const ta = e.currentTarget;
                const s = ta.selectionStart;
                const end = ta.selectionEnd;
                const next = `${content.slice(0, s)}  ${content.slice(end)}`;
                setContent(next);
                requestAnimationFrame(() => ta.setSelectionRange(s + 2, s + 2));
              }
            }}
            spellCheck={false}
            className="absolute inset-0 w-full h-full p-3 font-mono text-xs leading-[1.6] whitespace-pre overflow-auto bg-transparent text-transparent caret-sky-400 selection:bg-sky-500/30 focus:outline-none resize-none"
          />
        </div>
      </div>
    </div>
  );
};
