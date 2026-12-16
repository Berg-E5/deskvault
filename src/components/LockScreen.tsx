import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { VaultStatus } from '../../shared/types';

interface LockScreenProps {
  status: VaultStatus;
  onUnlocked: () => void;
}

export const LockScreen: React.FC<LockScreenProps> = ({ status, onUnlocked }) => {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const isSetup = !status.initialized;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!password) {
      setError('请输入主密码');
      return;
    }

    setLoading(true);
    try {
      if (isSetup) {
        if (password.length < 4) {
          setError('主密码至少需要 4 位字符');
          return;
        }
        if (password !== confirm) {
          setError('两次输入的主密码不一致');
          return;
        }
        await window.deskVault.vault.setup(password);
        onUnlocked();
      } else {
        const ok = await window.deskVault.vault.unlock(password);
        if (!ok) {
          setError('主密码不正确，请重试');
          return;
        }
        onUnlocked();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-950 text-slate-100">
      <div className="h-9 app-drag flex items-center px-4 border-b border-slate-800/80 bg-slate-900/80">
        <ShieldCheck className="w-4 h-4 text-sky-400 mr-2" />
        <span className="text-xs font-semibold tracking-wide text-slate-300">DeskVault RDM · 个人远程连接管理</span>
      </div>

      <div className="flex-1 flex items-center justify-center p-6 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-sky-950/30 via-slate-950 to-slate-950">
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 shadow-2xl p-8 backdrop-blur"
        >
          <div className="flex flex-col items-center text-center mb-6">
            <div className="w-14 h-14 rounded-2xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center mb-4">
              {isSetup ? <KeyRound className="w-7 h-7 text-sky-400" /> : <Lock className="w-7 h-7 text-sky-400" />}
            </div>
            <h1 className="text-xl font-bold text-slate-100">
              {isSetup ? '初始化本地加密凭据库' : '解锁 DeskVault 凭据库'}
            </h1>
            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
              {isSetup
                ? '所有会话密码与 SSH 私钥均通过 AES-256-GCM 本地加密保存，请妥善记住主密码。'
                : '输入主密码以解密本地 SQLite 会话与凭据库'}
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                {isSetup ? '设置主密码' : '主密码'}
              </label>
              <div className="relative">
                <input
                  type={showPwd ? 'text' : 'password'}
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isSetup ? '至少 4 位字符' : '请输入主密码'}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3.5 py-2.5 pr-10 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-1"
                >
                  {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {isSetup && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">确认主密码</label>
                <input
                  type={showPwd ? 'text' : 'password'}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="再次输入主密码"
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500"
                />
              </div>
            )}

            {error && (
              <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 py-2.5 text-sm font-semibold text-white transition-colors shadow-lg shadow-sky-900/30"
            >
              {loading ? '正在处理...' : isSetup ? '创建并进入工作台' : '解锁进入'}
            </button>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-800 text-[11px] text-slate-500 break-all">
            本地数据库：{status.vaultPath}
          </div>
        </form>
      </div>
    </div>
  );
};
