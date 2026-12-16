import React, { useState } from 'react';
import { Download, FileCode2, FileSpreadsheet, FileUp, Lock, Terminal, X } from 'lucide-react';
import { ImportSummary } from '../../../shared/types';

interface ImportExportModalProps {
  onClose: () => void;
  onImported: () => void;
}

export const ImportExportModal: React.FC<ImportExportModalProps> = ({ onClose, onImported }) => {
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [pkgPassword, setPkgPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  const handleExport = async (format: 'json' | 'csv' | 'encrypted') => {
    setBusy(true);
    setMessage('');
    setSummary(null);
    try {
      if (format === 'encrypted' && pkgPassword.length < 4) {
        setMessage('请先填写至少 4 位加密备份口令');
        return;
      }
      const res = await window.deskVault.io.exportVault(format, includeSecrets, pkgPassword);
      if (!res.canceled && res.filePath) {
        setMessage(`已导出到：${res.filePath}`);
      }
    } catch (err) {
      setMessage(`导出失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async (
    format: 'json' | 'csv' | 'rdm' | 'encrypted' | 'finalshell' | 'xshell' | 'mobaxterm',
  ) => {
    setBusy(true);
    setMessage('');
    setSummary(null);
    try {
      let pwd = pkgPassword;
      if (format === 'encrypted' && !pwd) {
        pwd = window.prompt('请输入 .dvault 加密备份包的解密口令：') || '';
        if (!pwd) return;
      }
      const res = await window.deskVault.io.importVault(format, pwd);
      if (!res.canceled && res.summary) {
        setSummary(res.summary);
        onImported();
      }
    } catch (err) {
      setMessage(`导入失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden text-xs">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold">多工具迁移导入 & 加密备份导出</h3>
          <button onClick={onClose} className="p-1 rounded hover:bg-slate-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto flex-1">
          {/* Import Section */}
          <div className="space-y-2.5">
            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
              <FileUp className="w-4 h-4 text-sky-400" /> 从其他工具或备份文件导入
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <button
                disabled={busy}
                onClick={() => handleImport('rdm')}
                className="p-3 rounded-xl border border-slate-700 bg-slate-950 hover:border-sky-500/70 text-left space-y-1"
              >
                <FileCode2 className="w-4 h-4 text-amber-400" />
                <div className="font-semibold text-slate-200">RDM (.rdm)</div>
                <div className="text-[11px] text-slate-400">Devolutions RDM 导出的 XML</div>
              </button>
              <button
                disabled={busy}
                onClick={() => handleImport('finalshell')}
                className="p-3 rounded-xl border border-slate-700 bg-slate-950 hover:border-sky-500/70 text-left space-y-1"
              >
                <Terminal className="w-4 h-4 text-sky-400" />
                <div className="font-semibold text-slate-200">FinalShell (.json)</div>
                <div className="text-[11px] text-slate-400">支持多选 conn/*.json</div>
              </button>
              <button
                disabled={busy}
                onClick={() => handleImport('xshell')}
                className="p-3 rounded-xl border border-slate-700 bg-slate-950 hover:border-sky-500/70 text-left space-y-1"
              >
                <Terminal className="w-4 h-4 text-emerald-400" />
                <div className="font-semibold text-slate-200">Xshell (.xsh)</div>
                <div className="text-[11px] text-slate-400">支持批量多选 .xsh 会话</div>
              </button>
              <button
                disabled={busy}
                onClick={() => handleImport('mobaxterm')}
                className="p-3 rounded-xl border border-slate-700 bg-slate-950 hover:border-sky-500/70 text-left space-y-1"
              >
                <Terminal className="w-4 h-4 text-violet-400" />
                <div className="font-semibold text-slate-200">MobaXterm</div>
                <div className="text-[11px] text-slate-400">.mxtsessions 导出文件</div>
              </button>
              <button
                disabled={busy}
                onClick={() => handleImport('csv')}
                className="p-3 rounded-xl border border-slate-700 bg-slate-950 hover:border-sky-500/70 text-left space-y-1"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                <div className="font-semibold text-slate-200">CSV 表格</div>
                <div className="text-[11px] text-slate-400">Excel 批量导入主机</div>
              </button>
              <button
                disabled={busy}
                onClick={() => handleImport('encrypted')}
                className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-950/20 hover:border-emerald-400 text-left space-y-1"
              >
                <Lock className="w-4 h-4 text-emerald-400" />
                <div className="font-semibold text-emerald-200">加密备份包 (.dvault)</div>
                <div className="text-[11px] text-slate-400">AES-256 口令加密完整包</div>
              </button>
            </div>
            <button
              disabled={busy}
              onClick={() => handleImport('json')}
              className="text-[11px] text-sky-400 hover:underline"
            >
              导入普通 DeskVault JSON 备份...
            </button>
          </div>

          {/* Export Section */}
          <div className="space-y-3 pt-3 border-t border-slate-800">
            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Download className="w-4 h-4 text-emerald-400" /> 导出备份
            </div>

            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2">
              <div className="font-medium text-emerald-300 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" /> 推荐：导出带口令保护的加密备份包 (.dvault)
              </div>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={pkgPassword}
                  onChange={(e) => setPkgPassword(e.target.value)}
                  placeholder="设置加密口令（至少 4 位，含全部密码与私钥）"
                  className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5"
                />
                <button
                  disabled={busy}
                  onClick={() => handleExport('encrypted')}
                  className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold shrink-0"
                >
                  导出 .dvault 加密包
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2 text-amber-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSecrets}
                onChange={(e) => setIncludeSecrets(e.target.checked)}
              />
              普通 JSON / CSV 导出时包含明文密码与私钥
            </label>
            <div className="flex gap-2.5">
              <button
                disabled={busy}
                onClick={() => handleExport('json')}
                className="flex-1 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold"
              >
                导出为 JSON
              </button>
              <button
                disabled={busy}
                onClick={() => handleExport('csv')}
                className="flex-1 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 font-semibold"
              >
                导出为 CSV 表格
              </button>
            </div>
          </div>

          {message && (
            <div className="rounded-lg bg-sky-500/10 border border-sky-500/30 p-3 text-sky-200 break-all">
              {message}
            </div>
          )}

          {summary && (
            <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 p-3 space-y-1 text-emerald-200">
              <div className="font-semibold">导入完成！</div>
              <div>
                新建/匹配分组：{summary.foldersCreated} · 导入会话：{summary.entriesCreated} · 导入凭据：
                {summary.credentialsCreated}
              </div>
              {summary.warnings.map((w, i) => (
                <div key={i} className="text-amber-300 text-[11px] pt-1">
                  {w}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
