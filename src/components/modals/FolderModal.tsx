import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, X } from 'lucide-react';
import { CredentialItem, CredentialMode, FolderItem } from '../../../shared/types';

interface FolderModalProps {
  folder: FolderItem | null;
  defaultParentId: string | null;
  folders: FolderItem[];
  credentials: CredentialItem[];
  onClose: () => void;
  onSaved: () => void;
}

export const FolderModal: React.FC<FolderModalProps> = ({
  folder,
  defaultParentId,
  folders,
  credentials,
  onClose,
  onSaved,
}) => {
  const [name, setName] = useState(folder?.name || '');
  const [parentId, setParentId] = useState<string>(folder?.parentId ?? defaultParentId ?? '');
  const [credentialMode, setCredentialMode] = useState<CredentialMode>(folder?.credentialMode || 'inherit');
  const [credentialId, setCredentialId] = useState<string>(folder?.credentialId || '');
  const [customUsername, setCustomUsername] = useState(folder?.customUsername || '');
  const [customDomain, setCustomDomain] = useState(folder?.customDomain || '');
  const [customPassword, setCustomPassword] = useState('');
  const [notes, setNotes] = useState(folder?.notes || '');
  const [showPwd, setShowPwd] = useState(false);
  const [loadedSecrets, setLoadedSecrets] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (folder && folder.credentialMode === 'custom' && !loadedSecrets) {
      window.deskVault.folder
        .secrets(folder.id)
        .then((s) => {
          setCustomPassword(s.password || '');
          setLoadedSecrets(true);
        })
        .catch(() => {});
    }
  }, [folder, loadedSecrets]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('请输入文件夹名称');
      return;
    }
    try {
      await window.deskVault.folder.save({
        id: folder?.id,
        parentId: parentId || null,
        name: name.trim(),
        credentialMode,
        credentialId: credentialMode === 'credential' ? credentialId || null : null,
        customUsername: customUsername.trim(),
        customDomain: customDomain.trim(),
        customPassword,
        keepExistingSecrets: Boolean(folder && !loadedSecrets),
        notes,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden text-xs"
      >
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold">{folder ? '编辑文件夹与继承凭据' : '新建分组文件夹'}</h3>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-slate-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">文件夹名称 *</label>
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：生产服务器"
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">上级文件夹</label>
              <select
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
              >
                <option value="">（根目录）</option>
                {folders
                  .filter((f) => f.id !== folder?.id)
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-slate-400 mb-1.5">目录级凭据（供子会话自动继承）</label>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  ['inherit', '继续向上继承'],
                  ['credential', '绑定凭据库'],
                  ['custom', '自定义目录凭据'],
                  ['none', '禁用继承'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setCredentialMode(m)}
                  className={`py-1.5 px-1.5 rounded-lg border text-[11px] font-medium ${
                    credentialMode === m
                      ? 'border-sky-500 bg-sky-500/20 text-sky-300'
                      : 'border-slate-700 bg-slate-950 text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {credentialMode === 'credential' && (
            <div>
              <label className="block text-slate-400 mb-1">选择凭据库条目</label>
              <select
                value={credentialId}
                onChange={(e) => setCredentialId(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
              >
                <option value="">-- 请选择 --</option>
                {credentials.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.username})
                  </option>
                ))}
              </select>
            </div>
          )}

          {credentialMode === 'custom' && (
            <div className="space-y-2.5 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-slate-400 mb-1">用户名</label>
                  <input
                    value={customUsername}
                    onChange={(e) => setCustomUsername(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">域 (可选)</label>
                  <input
                    value={customDomain}
                    onChange={(e) => setCustomDomain(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5"
                  />
                </div>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">密码</label>
                <div className="relative">
                  <input
                    type={showPwd ? 'text' : 'password'}
                    value={customPassword}
                    onChange={(e) => setCustomPassword(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 pr-8"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400"
                  >
                    {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-slate-400 mb-1">备注</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
            />
          </div>

          {error && <div className="text-rose-400">{error}</div>}
        </div>

        <div className="px-5 py-3 border-t border-slate-800 flex justify-end gap-2 bg-slate-950/60">
          <button type="button" onClick={onClose} className="px-4 py-1.5 rounded-lg border border-slate-700 text-slate-300">
            取消
          </button>
          <button type="submit" className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold">
            保存
          </button>
        </div>
      </form>
    </div>
  );
};
