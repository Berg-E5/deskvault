import React, { useEffect, useState } from 'react';
import {
  Cloud,
  CloudDownload,
  CloudUpload,
  FolderOpen,
  HardDrive,
  Lock,
  Moon,
  RotateCcw,
  Shield,
  Sun,
  Unlock,
  X,
} from 'lucide-react';
import { BackupFileInfo, VaultStatus } from '../../../shared/types';

interface SettingsModalProps {
  status: VaultStatus;
  onClose: () => void;
  onStatusUpdated: (status: VaultStatus) => void;
  onVaultReplaced: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  status,
  onClose,
  onStatusUpdated,
  onVaultReplaced,
}) => {
  const [tab, setTab] = useState<'general' | 'security' | 'sync'>('general');

  const [theme, setTheme] = useState<'dark' | 'light'>(status.theme);
  const [autoLockMinutes, setAutoLockMinutes] = useState<number>(status.autoLockMinutes);
  const [minimizeToTray, setMinimizeToTray] = useState<boolean>(status.minimizeToTray);
  const [launchAtStartup, setLaunchAtStartup] = useState<boolean>(status.launchAtStartup);
  const [clipboardClearSeconds, setClipboardClearSeconds] = useState<number>(status.clipboardClearSeconds);
  const [autoBackupEnabled, setAutoBackupEnabled] = useState<boolean>(status.autoBackupEnabled);
  const [webdavAutoSync, setWebdavAutoSync] = useState<boolean>(status.webdavAutoSync);
  const [terminalBgImage, setTerminalBgImage] = useState<string>(status.terminalBgImage);
  const [terminalBgOpacity, setTerminalBgOpacity] = useState<number>(status.terminalBgOpacity);

  const [webdavUrl, setWebdavUrl] = useState(status.webdav.url);
  const [webdavUser, setWebdavUser] = useState(status.webdav.username);
  const [webdavPass, setWebdavPass] = useState('');
  const [webdavFile, setWebdavFile] = useState(status.webdav.remoteFileName || 'deskvault.sqlite');

  const [backups, setBackups] = useState<BackupFileInfo[]>([]);
  const [backupDir, setBackupDir] = useState('');

  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [disablePwd, setDisablePwd] = useState('');

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const refreshBackups = async () => {
    try {
      const res = await window.deskVault.sync.listBackups();
      setBackups(res.items);
      setBackupDir(res.dir);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (tab === 'sync') refreshBackups();
  }, [tab]);

  const saveGeneral = async () => {
    setMsg('');
    setErr('');
    const updated = await window.deskVault.vault.updateSettings({
      theme,
      autoLockMinutes,
      minimizeToTray,
      launchAtStartup,
      clipboardClearSeconds,
      autoBackupEnabled,
      terminalBgImage,
      terminalBgOpacity,
    });
    onStatusUpdated(updated);
    setMsg('常规与系统设置已保存');
  };

  const saveWebDav = async () => {
    setMsg('');
    setErr('');
    const updated = await window.deskVault.vault.updateSettings({
      webdavUrl,
      webdavUsername: webdavUser,
      webdavPassword: webdavPass || undefined,
      webdavRemoteFileName: webdavFile,
      webdavAutoSync,
    });
    onStatusUpdated(updated);
    setWebdavPass('');
    setMsg('WebDAV 配置已加密保存');
  };

  const handleWebDavTest = async () => {
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      await saveWebDav();
      const res = await window.deskVault.sync.testWebDav();
      if (res.ok) setMsg(res.message);
      else setErr(res.message);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleWebDavPush = async () => {
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      await saveWebDav();
      const res = await window.deskVault.sync.pushWebDav();
      setMsg(`已加密上传 ${(res.bytes / 1024).toFixed(1)} KB 到 ${res.url}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleWebDavPull = async () => {
    if (!window.confirm('从云端拉取将覆盖本地当前配置（会自动先创建本地备份），确认继续？')) return;
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      await saveWebDav();
      const res = await window.deskVault.sync.pullWebDav();
      onStatusUpdated(res.status);
      onVaultReplaced();
      setMsg(`已从云端拉取 ${(res.bytes / 1024).toFixed(1)} KB 并重新加载数据库`);
      await refreshBackups();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleEnablePwd = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    if (newPwd.length < 4) {
      setErr('主密码至少 4 位');
      return;
    }
    if (newPwd !== confirmPwd) {
      setErr('两次输入的主密码不一致');
      return;
    }
    try {
      const st = await window.deskVault.vault.enablePassword(newPwd);
      onStatusUpdated(st);
      setNewPwd('');
      setConfirmPwd('');
      setMsg('已启用主密码保护，下次打开需要输入主密码解锁');
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    }
  };

  const handleChangePwd = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    if (newPwd.length < 4) {
      setErr('新主密码至少 4 位');
      return;
    }
    if (newPwd !== confirmPwd) {
      setErr('两次输入的新主密码不一致');
      return;
    }
    try {
      await window.deskVault.vault.changePassword(oldPwd, newPwd);
      setOldPwd('');
      setNewPwd('');
      setConfirmPwd('');
      setMsg('主密码已更新，所有本地密钥已重新加密');
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    }
  };

  const handleDisablePwd = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    if (!disablePwd) {
      setErr('请输入当前主密码以确认关闭');
      return;
    }
    try {
      const st = await window.deskVault.vault.disablePassword(disablePwd);
      onStatusUpdated(st);
      setDisablePwd('');
      setMsg('已关闭主密码保护，后续打开将免密直接进入工作台');
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden text-xs">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-bold">系统设置、安全与云同步</h3>
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-slate-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-2.5 border-b border-slate-800 flex gap-5">
          {(
            [
              ['general', '常规与托盘'],
              ['sync', 'WebDAV 云同步 & 本地备份'],
              ['security', '主密码安全'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => {
                setTab(id);
                setMsg('');
                setErr('');
              }}
              className={`pb-2 border-b-2 font-medium ${
                tab === id ? 'border-sky-500 text-sky-400' : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="p-5 space-y-5 overflow-y-auto flex-1">
          {tab === 'general' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-slate-300">外观主题</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setTheme('dark')}
                    className={`px-3 py-1.5 rounded-lg border flex items-center gap-1.5 ${
                      theme === 'dark' ? 'border-sky-500 bg-sky-500/20 text-sky-300' : 'border-slate-700 text-slate-400'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" /> 深色
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme('light')}
                    className={`px-3 py-1.5 rounded-lg border flex items-center gap-1.5 ${
                      theme === 'light' ? 'border-sky-500 bg-sky-500/20 text-sky-300' : 'border-slate-700 text-slate-400'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" /> 浅色
                  </button>
                </div>
              </div>

              <label className="flex items-center justify-between cursor-pointer">
                <div>
                  <div className="text-slate-200">关闭主窗口时最小化到系统托盘</div>
                  <div className="text-[11px] text-slate-500">常驻右下角托盘，右键托盘图标可一键直连收藏与最近主机</div>
                </div>
                <input
                  type="checkbox"
                  checked={minimizeToTray}
                  onChange={(e) => setMinimizeToTray(e.target.checked)}
                />
              </label>

              <label className="flex items-center justify-between cursor-pointer">
                <div>
                  <div className="text-slate-200">开机自动启动</div>
                  <div className="text-[11px] text-slate-500">独立打包为 .exe 后生效</div>
                </div>
                <input
                  type="checkbox"
                  checked={launchAtStartup}
                  onChange={(e) => setLaunchAtStartup(e.target.checked)}
                />
              </label>

              <label className="flex items-center justify-between cursor-pointer">
                <div>
                  <div className="text-slate-200">启动时自动本地备份数据库</div>
                  <div className="text-[11px] text-slate-500">每隔 6 小时自动生成一份本地快照，最多保留 20 份</div>
                </div>
                <input
                  type="checkbox"
                  checked={autoBackupEnabled}
                  onChange={(e) => setAutoBackupEnabled(e.target.checked)}
                />
              </label>

              <div className="flex items-center justify-between">
                <div>
                  <div className="text-slate-200">复制密码后自动清空剪贴板（秒，0 为关闭）</div>
                  <div className="text-[11px] text-slate-500">防止密码长期留在剪贴板误粘贴</div>
                </div>
                <input
                  type="number"
                  min={0}
                  max={600}
                  value={clipboardClearSeconds}
                  onChange={(e) => setClipboardClearSeconds(Number(e.target.value))}
                  className="w-24 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-right"
                />
              </div>

              {status.passwordProtected && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-300">空闲自动锁定时间（分钟，0 为关闭）</span>
                  <input
                    type="number"
                    min={0}
                    max={240}
                    value={autoLockMinutes}
                    onChange={(e) => setAutoLockMinutes(Number(e.target.value))}
                    className="w-24 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-right"
                  />
                </div>
              )}

              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2.5">
                <div className="font-semibold text-slate-200">SSH 终端个性背景图</div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await window.deskVault.dialog.pickImage();
                      if (!res.canceled && res.dataUrl) setTerminalBgImage(res.dataUrl);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200"
                  >
                    选择背景图片...
                  </button>
                  {terminalBgImage && (
                    <button
                      type="button"
                      onClick={() => setTerminalBgImage('')}
                      className="px-2.5 py-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15"
                    >
                      清除背景
                    </button>
                  )}
                  <span className="text-[11px] text-slate-400 ml-auto">
                    透明度：{Math.round(terminalBgOpacity * 100)}%
                  </span>
                  <input
                    type="range"
                    min={0.05}
                    max={0.6}
                    step={0.05}
                    value={terminalBgOpacity}
                    onChange={(e) => setTerminalBgOpacity(Number(e.target.value))}
                    className="w-24"
                  />
                </div>
              </div>

              <button
                onClick={saveGeneral}
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold"
              >
                保存设置
              </button>
            </div>
          )}

          {tab === 'sync' && (
            <div className="space-y-5">
              {/* WebDAV */}
              <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                  <Cloud className="w-4 h-4 text-sky-400" />
                  <span>WebDAV 加密云同步（支持坚果云 / Nextcloud / Alist 等）</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  多台电脑同步建议开启相同主密码（在「主密码安全」中设置），避免本机 DPAPI 密钥跨机无法解密。
                </p>
                <div className="grid grid-cols-3 gap-2.5">
                  <input
                    value={webdavUrl}
                    onChange={(e) => setWebdavUrl(e.target.value)}
                    placeholder="WebDAV 目录地址，如 https://dav.jianguoyun.com/dav/DeskVault/"
                    className="col-span-2 rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5"
                  />
                  <input
                    value={webdavFile}
                    onChange={(e) => setWebdavFile(e.target.value)}
                    placeholder="远端文件名"
                    className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5"
                  />
                  <input
                    value={webdavUser}
                    onChange={(e) => setWebdavUser(e.target.value)}
                    placeholder="WebDAV 账号"
                    className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5"
                  />
                  <input
                    type="password"
                    value={webdavPass}
                    onChange={(e) => setWebdavPass(e.target.value)}
                    placeholder={status.webdav.hasPassword ? '已保存（留空不变）' : 'WebDAV 应用密码'}
                    className="col-span-2 rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5"
                  />
                </div>
                <label className="flex items-center gap-2 text-emerald-300 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={webdavAutoSync}
                    onChange={(e) => setWebdavAutoSync(e.target.checked)}
                  />
                  启用自动静默同步（新建/修改会话或凭据后自动加密上传到 WebDAV）
                </label>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    disabled={busy}
                    onClick={handleWebDavTest}
                    className="px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200"
                  >
                    保存并测试连接
                  </button>
                  <button
                    disabled={busy}
                    onClick={handleWebDavPush}
                    className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium flex items-center gap-1"
                  >
                    <CloudUpload className="w-3.5 h-3.5" /> 上传到云端
                  </button>
                  <button
                    disabled={busy}
                    onClick={handleWebDavPull}
                    className="px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 font-medium flex items-center gap-1"
                  >
                    <CloudDownload className="w-3.5 h-3.5" /> 从云端拉取覆盖
                  </button>
                </div>
              </div>

              {/* Local Backups */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                    <HardDrive className="w-4 h-4 text-emerald-400" />
                    <span>本地数据库备份快照</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={async () => {
                        const info = await window.deskVault.sync.createBackup();
                        setMsg(`已创建本地备份：${info.name}`);
                        await refreshBackups();
                      }}
                      className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                    >
                      立即备份
                    </button>
                    <button
                      onClick={() => window.deskVault.sync.openBackupDir()}
                      className="px-2.5 py-1 rounded border border-slate-700 hover:bg-slate-800 text-slate-300 flex items-center gap-1"
                    >
                      <FolderOpen className="w-3 h-3" /> 打开目录
                    </button>
                  </div>
                </div>
                <div className="text-[11px] text-slate-500 truncate">{backupDir}</div>
                <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-800 divide-y divide-slate-800/70">
                  {backups.map((b) => (
                    <div key={b.path} className="px-3 py-2 flex items-center justify-between bg-slate-950/50">
                      <div className="min-w-0">
                        <div className="font-mono text-slate-200 truncate">{b.name}</div>
                        <div className="text-[10px] text-slate-500">
                          {(b.size / 1024).toFixed(1)} KB · {new Date(b.modifiedAt).toLocaleString()}
                        </div>
                      </div>
                      <button
                        onClick={async () => {
                          if (!window.confirm(`确认还原备份「${b.name}」？`)) return;
                          const st = await window.deskVault.sync.restoreBackup(b.path);
                          onStatusUpdated(st);
                          onVaultReplaced();
                          setMsg(`已还原备份：${b.name}`);
                        }}
                        className="px-2.5 py-1 rounded border border-slate-700 hover:bg-slate-800 text-sky-300 flex items-center gap-1 shrink-0"
                      >
                        <RotateCcw className="w-3 h-3" /> 还原
                      </button>
                    </div>
                  ))}
                  {backups.length === 0 && (
                    <div className="py-5 text-center text-slate-500">暂无本地备份，点击上方「立即备份」生成快照。</div>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'security' && (
            <div className="space-y-4">
              {!status.passwordProtected ? (
                <form onSubmit={handleEnablePwd} className="space-y-2.5">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                    <Unlock className="w-3.5 h-3.5 text-emerald-400" />
                    <span>当前为免密直接启动</span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    所有会话密码仍通过 Windows DPAPI + AES-256-GCM 加密保存在本地。如需跨电脑 WebDAV 同步或启动口令保护，可在下方开启主密码：
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="password"
                      value={newPwd}
                      onChange={(e) => setNewPwd(e.target.value)}
                      placeholder="设置主密码（至少 4 位）"
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
                    />
                    <input
                      type="password"
                      value={confirmPwd}
                      onChange={(e) => setConfirmPwd(e.target.value)}
                      placeholder="确认主密码"
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg border border-sky-500/50 bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 font-semibold"
                  >
                    启用主密码保护
                  </button>
                </form>
              ) : (
                <>
                  <form onSubmit={handleChangePwd} className="space-y-2.5">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                      <Lock className="w-3.5 h-3.5 text-amber-400" />
                      <span>修改主密码</span>
                    </div>
                    <input
                      type="password"
                      value={oldPwd}
                      onChange={(e) => setOldPwd(e.target.value)}
                      placeholder="当前主密码"
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
                    />
                    <div className="grid grid-cols-2 gap-2.5">
                      <input
                        type="password"
                        value={newPwd}
                        onChange={(e) => setNewPwd(e.target.value)}
                        placeholder="新主密码（至少 4 位）"
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
                      />
                      <input
                        type="password"
                        value={confirmPwd}
                        onChange={(e) => setConfirmPwd(e.target.value)}
                        placeholder="确认新主密码"
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-4 py-1.5 rounded-lg border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 font-semibold"
                    >
                      重新加密并修改主密码
                    </button>
                  </form>

                  <form onSubmit={handleDisablePwd} className="space-y-2.5 pt-4 border-t border-slate-800">
                    <div className="font-semibold text-slate-200">关闭主密码保护（改为免密启动）</div>
                    <div className="flex gap-2">
                      <input
                        type="password"
                        value={disablePwd}
                        onChange={(e) => setDisablePwd(e.target.value)}
                        placeholder="输入当前主密码确认关闭"
                        className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
                      />
                      <button
                        type="submit"
                        className="px-4 py-1.5 rounded-lg border border-rose-500/50 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 font-semibold shrink-0"
                      >
                        取消主密码
                      </button>
                    </div>
                  </form>
                </>
              )}

              <div className="pt-3 border-t border-slate-800 text-[11px] text-slate-500 break-all">
                SQLite 数据库路径：{status.vaultPath}
              </div>
            </div>
          )}

          {msg && <div className="rounded-lg bg-emerald-500/15 text-emerald-300 px-3 py-2 break-all">{msg}</div>}
          {err && <div className="rounded-lg bg-rose-500/15 text-rose-300 px-3 py-2 break-all">{err}</div>}
        </div>
      </div>
    </div>
  );
};
