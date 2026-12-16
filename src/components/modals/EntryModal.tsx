import React, { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, KeyRound, Sparkles, X } from 'lucide-react';
import {
  CredentialItem,
  CredentialMode,
  EntryConfig,
  EnvColor,
  FolderItem,
  ProtocolType,
  SessionEntry,
  SessionEntryInput,
} from '../../../shared/types';
import { ENV_COLOR_META } from '../../utils/envColor';
import { generateStrongPassword } from '../../utils/passwordGen';

interface EntryModalProps {
  entry: SessionEntry | null;
  defaultFolderId: string | null;
  folders: FolderItem[];
  credentials: CredentialItem[];
  allEntries: SessionEntry[];
  onClose: () => void;
  onSaved: () => void;
}

const DEFAULT_PORTS: Record<ProtocolType, number> = {
  rdp: 3389,
  ssh: 22,
  sftp: 22,
  vnc: 5900,
  web: 443,
  telnet: 23,
};

function findInheritedFolderSource(
  folderId: string | null,
  folders: FolderItem[],
  credentials: CredentialItem[],
): string | null {
  const folderMap = new Map(folders.map((f) => [f.id, f]));
  const credMap = new Map(credentials.map((c) => [c.id, c]));
  let curId = folderId;
  const seen = new Set<string>();
  while (curId && !seen.has(curId)) {
    seen.add(curId);
    const f = folderMap.get(curId);
    if (!f) break;
    if (f.credentialMode === 'custom') {
      return `文件夹「${f.name}」(${f.customUsername || '已配密码'})`;
    }
    if (f.credentialMode === 'credential' && f.credentialId) {
      const c = credMap.get(f.credentialId);
      return `文件夹「${f.name}」→ 凭据「${c?.name || '未知'}」`;
    }
    if (f.credentialMode === 'none') return null;
    curId = f.parentId;
  }
  return null;
}

export const EntryModal: React.FC<EntryModalProps> = ({
  entry,
  defaultFolderId,
  folders,
  credentials,
  allEntries,
  onClose,
  onSaved,
}) => {
  const initialFolderId = entry?.folderId ?? defaultFolderId ?? '';
  const initialInherited = useMemo(
    () => findInheritedFolderSource(initialFolderId || null, folders, credentials),
    [initialFolderId, folders, credentials],
  );

  const [tab, setTab] = useState<'basic' | 'advanced'>('basic');
  const [name, setName] = useState(entry?.name || '');
  const [folderId, setFolderId] = useState<string>(initialFolderId);
  const [protocol, setProtocol] = useState<ProtocolType>(entry?.protocol || 'rdp');
  const [host, setHost] = useState(entry?.host || '');
  const [port, setPort] = useState<number>(entry?.port || DEFAULT_PORTS[entry?.protocol || 'rdp']);
  const [url, setUrl] = useState(entry?.url || '');
  const [tagsText, setTagsText] = useState((entry?.tags || []).join(', '));
  const [favorite, setFavorite] = useState(Boolean(entry?.favorite));
  const [notes, setNotes] = useState(entry?.notes || '');

  const [credentialMode, setCredentialMode] = useState<CredentialMode>(
    entry?.credentialMode || (initialInherited ? 'inherit' : 'custom'),
  );
  const [credentialId, setCredentialId] = useState<string>(entry?.credentialId || '');
  const [customUsername, setCustomUsername] = useState(entry?.customUsername || '');
  const [customDomain, setCustomDomain] = useState(entry?.customDomain || '');
  const [customPassword, setCustomPassword] = useState('');
  const [customPrivateKey, setCustomPrivateKey] = useState('');
  const [customPassphrase, setCustomPassphrase] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [showSshKey, setShowSshKey] = useState(Boolean(entry?.hasCustomPrivateKey));
  const [loadedSecrets, setLoadedSecrets] = useState(false);

  const [config, setConfig] = useState<EntryConfig>(
    entry?.config || {
      colorDepth: 32,
      smartSizing: true,
      dynamicResize: true,
      redirectClipboard: true,
      redirectDrives: false,
      redirectAudio: true,
      enableNla: true,
      authLevel: 0,
      fontSize: 14,
      keepAliveInterval: 20,
      scaleViewport: true,
      viewOnly: false,
      isolatedSession: true,
      autoFillEnabled: false,
      ignoreCertErrors: false,
    },
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const sshEntries = useMemo(
    () => allEntries.filter((e) => (e.protocol === 'ssh' || e.protocol === 'sftp') && e.id !== entry?.id),
    [allEntries, entry?.id],
  );

  const inheritedSource = useMemo(
    () => findInheritedFolderSource(folderId || null, folders, credentials),
    [folderId, folders, credentials],
  );

  useEffect(() => {
    if (entry && entry.credentialMode === 'custom' && !loadedSecrets) {
      window.deskVault.entry
        .customSecrets(entry.id)
        .then((s) => {
          setCustomPassword(s.password || '');
          setCustomPrivateKey(s.privateKey || '');
          setCustomPassphrase(s.passphrase || '');
          if (s.privateKey) setShowSshKey(true);
          setLoadedSecrets(true);
        })
        .catch(() => {});
    }
  }, [entry, loadedSecrets]);

  const handleProtocolChange = (next: ProtocolType) => {
    setProtocol(next);
    if (!entry) {
      setPort(DEFAULT_PORTS[next]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('请填写会话名称');
      return;
    }
    if (protocol === 'web' && !url.trim() && !host.trim()) {
      setError('请填写 Web 网址');
      return;
    }
    if (protocol !== 'web' && !host.trim()) {
      setError('请填写主机地址 / IP');
      return;
    }

    setSaving(true);
    try {
      const payload: SessionEntryInput = {
        id: entry?.id,
        folderId: folderId || null,
        name: name.trim(),
        protocol,
        host: host.trim(),
        port: Number(port) || DEFAULT_PORTS[protocol],
        url: url.trim(),
        credentialMode,
        credentialId: credentialMode === 'credential' ? credentialId || null : null,
        customUsername: customUsername.trim(),
        customDomain: customDomain.trim(),
        customPassword,
        customPrivateKey,
        customPassphrase,
        keepExistingSecrets: Boolean(entry && !loadedSecrets),
        config,
        tags: tagsText
          .split(/[,，]/)
          .map((t) => t.trim())
          .filter(Boolean),
        favorite,
        notes,
      };
      await window.deskVault.entry.save(payload);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold">{entry ? '编辑会话属性' : '新建远程会话'}</h3>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-slate-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="px-5 pt-2.5 border-b border-slate-800 flex gap-5 text-xs">
          {(
            [
              ['basic', '基本连接与账号密码'],
              ['advanced', '协议高级 / 网关 / 跳板 / 唤醒'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`pb-2 border-b-2 font-medium transition-colors ${
                tab === id ? 'border-sky-500 text-sky-400' : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {tab === 'basic' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">会话名称 *</label>
                  <input
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="例如：美西生产机-01"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">所属文件夹</label>
                  <select
                    value={folderId}
                    onChange={(e) => setFolderId(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                  >
                    <option value="">（根目录）</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-slate-400 mb-1.5">协议类型</label>
                <div className="grid grid-cols-6 gap-1.5">
                  {(
                    [
                      ['rdp', 'RDP'],
                      ['ssh', 'SSH'],
                      ['sftp', 'SFTP'],
                      ['vnc', 'VNC'],
                      ['web', 'Web'],
                      ['telnet', 'Telnet'],
                    ] as const
                  ).map(([p, label]) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handleProtocolChange(p)}
                      className={`py-2 px-2 rounded-lg border text-center font-medium transition-colors ${
                        protocol === p
                          ? 'border-sky-500 bg-sky-500/20 text-sky-300'
                          : 'border-slate-700 bg-slate-950 text-slate-400 hover:border-slate-600'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {protocol === 'web' ? (
                <div>
                  <label className="block text-slate-400 mb-1">目标网址 URL *</label>
                  <input
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://192.168.1.1:8006"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label className="block text-slate-400 mb-1">主机地址 / IP *</label>
                    <input
                      value={host}
                      onChange={(e) => setHost(e.target.value)}
                      placeholder="192.168.1.100 或 server.example.com"
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">端口</label>
                    <input
                      type="number"
                      value={port}
                      onChange={(e) => setPort(Number(e.target.value))}
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                  </div>
                </div>
              )}

              {/* Credentials Section directly on Main Screen */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                    <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                    <span>登录账号与密码</span>
                  </div>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        ['custom', '自定义'],
                        ['inherit', '继承目录'],
                        ['credential', '凭据库'],
                        ['none', '无'],
                      ] as const
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setCredentialMode(m)}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                          credentialMode === m
                            ? 'bg-sky-600 text-white'
                            : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {credentialMode === 'custom' && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-slate-400 mb-1">用户名</label>
                        <input
                          value={customUsername}
                          onChange={(e) => setCustomUsername(e.target.value)}
                          placeholder={protocol === 'rdp' ? 'Administrator' : 'root'}
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1">密码</label>
                        <div className="relative flex items-center">
                          <input
                            type={showPwd ? 'text' : 'password'}
                            value={customPassword}
                            onChange={(e) => setCustomPassword(e.target.value)}
                            placeholder="AES-256 加密存储"
                            className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 pr-14 text-slate-100 focus:outline-none focus:border-sky-500"
                          />
                          <div className="absolute right-1.5 flex items-center gap-0.5">
                            <button
                              type="button"
                              title="生成 16 位强密码"
                              onClick={() => {
                                setCustomPassword(generateStrongPassword(16));
                                setShowPwd(true);
                              }}
                              className="p-1 text-amber-400 hover:text-amber-300"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowPwd((v) => !v)}
                              className="p-1 text-slate-400 hover:text-slate-200"
                            >
                              {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        </div>
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1">域 (可选)</label>
                        <input
                          value={customDomain}
                          onChange={(e) => setCustomDomain(e.target.value)}
                          placeholder="WORKGROUP"
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
                        />
                      </div>
                    </div>

                    {(protocol === 'ssh' || protocol === 'sftp') && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setShowSshKey((v) => !v)}
                          className="text-[11px] text-sky-400 hover:underline"
                        >
                          {showSshKey ? '收起 SSH 私钥配置' : '+ 使用 SSH 私钥认证（可选）'}
                        </button>
                        {showSshKey && (
                          <div className="mt-2 space-y-2">
                            <textarea
                              rows={3}
                              value={customPrivateKey}
                              onChange={(e) => setCustomPrivateKey(e.target.value)}
                              placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                              className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100 font-mono text-[11px]"
                            />
                            <input
                              type={showPwd ? 'text' : 'password'}
                              value={customPassphrase}
                              onChange={(e) => setCustomPassphrase(e.target.value)}
                              placeholder="私钥口令 Passphrase（如无留空）"
                              className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {credentialMode === 'inherit' && (
                  <div className="text-[11px] text-slate-300">
                    {inheritedSource ? (
                      <span className="text-emerald-400">当前将自动继承：{inheritedSource}</span>
                    ) : (
                      <span className="text-amber-300">
                        所选文件夹暂未配置继承凭据；你可以在左侧文件夹右键配置，或点击上方「自定义」直接填写账号密码。
                      </span>
                    )}
                  </div>
                )}

                {credentialMode === 'credential' && (
                  <div>
                    <select
                      value={credentialId}
                      onChange={(e) => setCredentialId(e.target.value)}
                      className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-slate-100"
                    >
                      <option value="">-- 从个人凭据库选择 --</option>
                      {credentials.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.domain ? `${c.domain}\\` : ''}
                          {c.username || '无用户名'})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {credentialMode === 'none' && (
                  <div className="text-[11px] text-slate-500">连接时不自动传入账号密码，由目标主机交互输入。</div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block text-slate-400 mb-1">标签（逗号分隔）</label>
                  <input
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    placeholder="生产, Windows, 亚马逊"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">环境色标（区分生产/测试）</label>
                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                    {(['none', 'red', 'amber', 'emerald', 'sky', 'violet'] as EnvColor[]).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() =>
                          setConfig({
                            ...config,
                            color: c,
                            safeGuard: c === 'red' ? true : config.safeGuard,
                          })
                        }
                        className={`px-2 py-1 rounded-md border text-[11px] flex items-center gap-1 ${
                          (config.color || 'none') === c
                            ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                            : 'border-slate-700 bg-slate-950 text-slate-400'
                        }`}
                      >
                        {c !== 'none' && <span className={`w-2 h-2 rounded-full ${ENV_COLOR_META[c].dotClass}`} />}
                        <span>{ENV_COLOR_META[c].label.split(' ')[0]}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 text-slate-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={favorite}
                    onChange={(e) => setFavorite(e.target.checked)}
                    className="rounded border-slate-600"
                  />
                  加入星标收藏
                </label>
                {(protocol === 'ssh' || protocol === 'rdp') && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.autoReconnect !== false}
                      onChange={(e) => setConfig({ ...config, autoReconnect: e.target.checked })}
                    />
                    网络闪断自动重连
                  </label>
                )}
                {protocol === 'ssh' && (
                  <label className="flex items-center gap-2 cursor-pointer text-rose-300">
                    <input
                      type="checkbox"
                      checked={Boolean(config.safeGuard || config.color === 'red')}
                      onChange={(e) => setConfig({ ...config, safeGuard: e.target.checked })}
                    />
                    高危命令拦截保护（rm -rf / reboot 等二次确认）
                  </label>
                )}
              </div>

              <div>
                <label className="block text-slate-400 mb-1">备注</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>
            </>
          )}

          {tab === 'advanced' && (
            <div className="space-y-4">
              {protocol === 'rdp' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-400 mb-1">色彩深度</label>
                      <select
                        value={config.colorDepth || 32}
                        onChange={(e) => setConfig({ ...config, colorDepth: Number(e.target.value) as 16 | 24 | 32 })}
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
                      >
                        <option value={32}>32 位真彩色</option>
                        <option value={24}>24 位</option>
                        <option value={16}>16 位（低带宽）</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">证书验证策略</label>
                      <select
                        value={config.authLevel ?? 0}
                        onChange={(e) => setConfig({ ...config, authLevel: Number(e.target.value) as 0 | 1 | 2 })}
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
                      >
                        <option value={0}>不验证直接连接（推荐，免自签名弹窗）</option>
                        <option value={2}>警告并允许连接</option>
                        <option value={1}>严格验证（不匹配则拒绝）</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    {(
                      [
                        ['dynamicResize', '窗口缩放时动态调整远程分辨率'],
                        ['smartSizing', '启用智能缩放 (SmartSizing)'],
                        ['redirectClipboard', '共享本地剪贴板'],
                        ['redirectDrives', '映射本地磁盘驱动器'],
                        ['redirectAudio', '播放远程音频'],
                        ['enableNla', '启用网络级身份验证 (NLA / CredSSP)'],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key} className="flex items-center gap-2 text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config[key] !== false && Boolean(config[key] ?? (key !== 'redirectDrives'))}
                          onChange={(e) => setConfig({ ...config, [key]: e.target.checked })}
                        />
                        {label}
                      </label>
                    ))}
                  </div>

                  {/* RD Gateway */}
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2.5">
                    <label className="flex items-center gap-2 font-semibold text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(config.gatewayEnabled)}
                        onChange={(e) => setConfig({ ...config, gatewayEnabled: e.target.checked })}
                      />
                      启用 RD Gateway（远程桌面网关）
                    </label>
                    {config.gatewayEnabled && (
                      <div className="grid grid-cols-2 gap-2.5">
                        <input
                          value={config.gatewayHost || ''}
                          onChange={(e) => setConfig({ ...config, gatewayHost: e.target.value })}
                          placeholder="网关地址，如 rdgw.company.com"
                          className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 col-span-2"
                        />
                        <input
                          value={config.gatewayUsername || ''}
                          onChange={(e) => setConfig({ ...config, gatewayUsername: e.target.value })}
                          placeholder="网关用户名（留空则复用 RDP 凭据）"
                          className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5"
                        />
                        <input
                          type="password"
                          value={config.gatewayPassword || ''}
                          onChange={(e) => setConfig({ ...config, gatewayPassword: e.target.value })}
                          placeholder="网关密码（可选）"
                          className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5"
                        />
                      </div>
                    )}
                  </div>
                </>
              )}

              {(protocol === 'ssh' || protocol === 'sftp') && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-400 mb-1">终端字号</label>
                      <input
                        type="number"
                        value={config.fontSize || 14}
                        onChange={(e) => setConfig({ ...config, fontSize: Number(e.target.value) })}
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">心跳间隔（秒）</label>
                      <input
                        type="number"
                        value={config.keepAliveInterval ?? 20}
                        onChange={(e) => setConfig({ ...config, keepAliveInterval: Number(e.target.value) })}
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">SSH 跳板机 (Jump Host / Bastion，可选)</label>
                    <select
                      value={config.jumpEntryId || ''}
                      onChange={(e) => setConfig({ ...config, jumpEntryId: e.target.value || null })}
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2"
                    >
                      <option value="">直连（不使用跳板机）</option>
                      {sshEntries.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.host}:{s.port})
                        </option>
                      ))}
                    </select>
                  </div>
                  {protocol === 'ssh' && (
                    <div>
                      <label className="block text-slate-400 mb-1">登录后自动执行命令（可选）</label>
                      <input
                        value={config.startupCommand || ''}
                        onChange={(e) => setConfig({ ...config, startupCommand: e.target.value })}
                        placeholder="例如：cd /var/www && ls -la"
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 font-mono"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-slate-400 mb-1">SFTP 默认打开路径（可选）</label>
                    <input
                      value={config.sftpDefaultPath || ''}
                      onChange={(e) => setConfig({ ...config, sftpDefaultPath: e.target.value })}
                      placeholder="留空则默认用户主目录"
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 font-mono"
                    />
                  </div>
                </>
              )}

              {protocol === 'vnc' && (
                <div className="space-y-2.5">
                  <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.scaleViewport !== false}
                      onChange={(e) => setConfig({ ...config, scaleViewport: e.target.checked })}
                    />
                    自动缩放画面以适配窗口
                  </label>
                  <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(config.viewOnly)}
                      onChange={(e) => setConfig({ ...config, viewOnly: e.target.checked })}
                    />
                    默认只读模式（禁用鼠标键盘输入）
                  </label>
                </div>
              )}

              {/* SSH Tunnel option for RDP & VNC */}
              {(protocol === 'rdp' || protocol === 'vnc') && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
                  <label className="block font-semibold text-slate-200">SSH 隧道端口转发（通过跳板机连内网）</label>
                  <select
                    value={config.sshTunnelEntryId || ''}
                    onChange={(e) => setConfig({ ...config, sshTunnelEntryId: e.target.value || null })}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5"
                  >
                    <option value="">直连（不使用 SSH 隧道）</option>
                    {sshEntries.map((s) => (
                      <option key={s.id} value={s.id}>
                        经由 SSH：{s.name} ({s.host}:{s.port})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {protocol === 'web' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.isolatedSession !== false}
                        onChange={(e) => setConfig({ ...config, isolatedSession: e.target.checked })}
                      />
                      独立 Cookie 与缓存隔离沙盒
                    </label>
                    <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(config.ignoreCertErrors)}
                        onChange={(e) => setConfig({ ...config, ignoreCertErrors: e.target.checked })}
                      />
                      忽略自签名 HTTPS 证书错误
                    </label>
                    <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(config.autoFillEnabled)}
                        onChange={(e) => setConfig({ ...config, autoFillEnabled: e.target.checked })}
                      />
                      页面加载后自动填充账号密码
                    </label>
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1">独立代理（留空则走系统代理）</label>
                    <input
                      value={config.proxyRules || ''}
                      onChange={(e) => setConfig({ ...config, proxyRules: e.target.value })}
                      placeholder="例如：socks5://127.0.0.1:1080 或 http://127.0.0.1:7890"
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 font-mono"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-slate-400 mb-1">用户名选择器（可选）</label>
                      <input
                        value={config.usernameSelector || ''}
                        onChange={(e) => setConfig({ ...config, usernameSelector: e.target.value })}
                        placeholder="#username"
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">密码选择器（可选）</label>
                      <input
                        value={config.passwordSelector || ''}
                        onChange={(e) => setConfig({ ...config, passwordSelector: e.target.value })}
                        placeholder="#password"
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">登录按钮选择器（可选）</label>
                      <input
                        value={config.submitSelector || ''}
                        onChange={(e) => setConfig({ ...config, submitSelector: e.target.value })}
                        placeholder="button[type=submit]"
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Wake-on-LAN for non-web hosts */}
              {protocol !== 'web' && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
                  <label className="flex items-center gap-2 font-semibold text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(config.wolEnabled)}
                      onChange={(e) => setConfig({ ...config, wolEnabled: e.target.checked })}
                    />
                    Wake-on-LAN（连接前自动发送魔术包唤醒）
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      value={config.wolMac || ''}
                      onChange={(e) => setConfig({ ...config, wolMac: e.target.value })}
                      placeholder="网卡 MAC 地址，如 AA:BB:CC:DD:EE:FF"
                      className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 font-mono"
                    />
                    <input
                      value={config.wolBroadcast || ''}
                      onChange={(e) => setConfig({ ...config, wolBroadcast: e.target.value })}
                      placeholder="广播地址（默认 255.255.255.255）"
                      className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 font-mono"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="rounded-lg bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-rose-300">{error}</div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-end gap-2 bg-slate-950/60">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs text-slate-300"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-semibold text-white"
          >
            {saving ? '保存中...' : '保存会话'}
          </button>
        </div>
      </form>
    </div>
  );
};
