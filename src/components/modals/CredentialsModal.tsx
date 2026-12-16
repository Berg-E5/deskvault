import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { CredentialItem } from '../../../shared/types';
import { generateStrongPassword } from '../../utils/passwordGen';

interface CredentialsModalProps {
  credentials: CredentialItem[];
  onClose: () => void;
  onChanged: () => void;
}

export const CredentialsModal: React.FC<CredentialsModalProps> = ({ credentials, onClose, onChanged }) => {
  const [editing, setEditing] = useState<CredentialItem | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [domain, setDomain] = useState('');
  const [password, setPassword] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [notes, setNotes] = useState('');
  const [showPwd, setShowPwd] = useState(false);

  const startNew = () => {
    setIsNew(true);
    setEditing(null);
    setName('');
    setUsername('');
    setDomain('');
    setPassword('');
    setPrivateKey('');
    setPassphrase('');
    setNotes('');
  };

  const startEdit = async (item: CredentialItem) => {
    setIsNew(false);
    setEditing(item);
    setName(item.name);
    setUsername(item.username);
    setDomain(item.domain);
    setNotes(item.notes);
    try {
      const s = await window.deskVault.cred.secrets(item.id);
      setPassword(s.password || '');
      setPrivateKey(s.privateKey || '');
      setPassphrase(s.passphrase || '');
    } catch {
      setPassword('');
      setPrivateKey('');
      setPassphrase('');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await window.deskVault.cred.save({
      id: editing?.id,
      name: name.trim(),
      username: username.trim(),
      domain: domain.trim(),
      password,
      privateKey,
      passphrase,
      notes,
    });
    setIsNew(false);
    setEditing(null);
    onChanged();
  };

  const handleDelete = async (item: CredentialItem) => {
    if (!window.confirm(`确认删除凭据「${item.name}」？`)) return;
    await window.deskVault.cred.delete(item.id);
    if (editing?.id === item.id) setEditing(null);
    onChanged();
  };

  const showForm = isNew || Boolean(editing);

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl h-[78vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden text-xs">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-bold">个人凭据库（集中复用 & 加密存储）</h3>
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-slate-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 flex min-h-0">
          {/* Left list */}
          <div className="w-64 border-r border-slate-800 flex flex-col bg-slate-950/40">
            <div className="p-2.5 border-b border-slate-800">
              <button
                onClick={startNew}
                className="w-full py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> 新增凭据
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
              {credentials.map((c) => (
                <div
                  key={c.id}
                  onClick={() => startEdit(c)}
                  className={`p-2 rounded-lg cursor-pointer flex items-center justify-between group ${
                    editing?.id === c.id ? 'bg-sky-600/20 ring-1 ring-sky-500/40' : 'hover:bg-slate-800/60'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-200 truncate">{c.name}</div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {c.domain ? `${c.domain}\\` : ''}
                      {c.username || '无用户名'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        startEdit(c);
                      }}
                      className="p-1 rounded hover:bg-slate-700 text-slate-300"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(c);
                      }}
                      className="p-1 rounded hover:bg-slate-700 text-rose-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
              {credentials.length === 0 && (
                <div className="p-6 text-center text-slate-500">暂无凭据，点击上方新增。</div>
              )}
            </div>
          </div>

          {/* Right editor */}
          <div className="flex-1 p-5 overflow-y-auto">
            {showForm ? (
              <form onSubmit={handleSave} className="space-y-3.5">
                <div className="text-sm font-semibold text-slate-200">{isNew ? '新建凭据' : `编辑：${editing?.name}`}</div>
                <div>
                  <label className="block text-slate-400 mb-1">凭据名称 *</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="例如：阿里云统一 Root / 公司域管理员"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">用户名</label>
                    <input
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">域 (可选)</label>
                    <input
                      value={domain}
                      onChange={(e) => setDomain(e.target.value)}
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">密码</label>
                  <div className="relative">
                    <input
                      type={showPwd ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 pr-16"
                    />
                    <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                      <button
                        type="button"
                        title="生成 16 位强密码"
                        onClick={() => {
                          setPassword(generateStrongPassword(16));
                          setShowPwd(true);
                        }}
                        className="p-0.5 text-amber-400 hover:text-amber-300"
                      >
                        <Sparkles className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowPwd((v) => !v)}
                        className="p-0.5 text-slate-400"
                      >
                        {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">SSH 私钥 (可选)</label>
                  <textarea
                    rows={4}
                    value={privateKey}
                    onChange={(e) => setPrivateKey(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 font-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">私钥口令 Passphrase (可选)</label>
                  <input
                    type={showPwd ? 'text' : 'password'}
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">备注</label>
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
                  />
                </div>
                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsNew(false);
                      setEditing(null);
                    }}
                    className="px-3.5 py-1.5 rounded-lg border border-slate-700 text-slate-300"
                  >
                    取消
                  </button>
                  <button type="submit" className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold">
                    保存凭据
                  </button>
                </div>
              </form>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-slate-500 text-center">
                <KeyRound className="w-10 h-10 mb-2 text-slate-700" />
                <div>在左侧选择一条凭据查看/编辑，或点击「新增凭据」。</div>
                <div className="text-[11px] mt-1">文件夹和会话都可以直接绑定这里的凭据，修改一次全局生效。</div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
