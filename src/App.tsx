import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ClipboardList,
  Cloud,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import {
  AppSettings,
  CheckResult,
  CredentialItem,
  FolderItem,
  LocalShellType,
  PortForwardRule,
  ProtocolType,
  QuickConnectRequest,
  ResolvedCredentialPreview,
  SessionEntry,
  SnippetItem,
  SplitLayout,
  VaultStatus,
} from '../shared/types';
import { LockScreen } from './components/LockScreen';
import { ProtocolBadge, SidebarTree } from './components/SidebarTree';
import { OpenTab, WorkspaceArea } from './components/WorkspaceArea';
import { AuditLogModal } from './components/modals/AuditLogModal';
import { BatchRunnerModal } from './components/modals/BatchRunnerModal';
import { CommandPaletteModal, PaletteAction } from './components/modals/CommandPaletteModal';
import { CredentialsModal } from './components/modals/CredentialsModal';
import { EntryModal } from './components/modals/EntryModal';
import { FolderModal } from './components/modals/FolderModal';
import { ImportExportModal } from './components/modals/ImportExportModal';
import { NetworkToolsModal } from './components/modals/NetworkToolsModal';
import { PortForwardsModal } from './components/modals/PortForwardsModal';
import { SettingsModal } from './components/modals/SettingsModal';
import { RdpSessionView } from './components/sessions/RdpSessionView';
import { SftpSessionView } from './components/sessions/SftpSessionView';
import { SshSessionView } from './components/sessions/SshSessionView';
import { TelnetSessionView } from './components/sessions/TelnetSessionView';
import { VncSessionView } from './components/sessions/VncSessionView';
import { WebSessionView } from './components/sessions/WebSessionView';

function makeTabId(entryId: string): string {
  return `tab-${entryId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function parseQuickConnectInput(raw: string, fallbackProto: ProtocolType): QuickConnectRequest | null {
  const input = raw.trim();
  if (!input) return null;

  let protocol: ProtocolType = fallbackProto;
  let rest = input;

  const schemeMatch = rest.match(/^(rdp|ssh|sftp|vnc|telnet|https?):\/\//i);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme === 'http' || scheme === 'https') {
      return { protocol: 'web', host: '', port: scheme === 'http' ? 80 : 443, url: input };
    }
    protocol = scheme as ProtocolType;
    rest = rest.slice(schemeMatch[0].length);
  } else if (fallbackProto === 'web') {
    return { protocol: 'web', host: '', port: 443, url: input.includes('://') ? input : `https://${input}` };
  }

  let username = '';
  const atIdx = rest.lastIndexOf('@');
  if (atIdx > 0) {
    username = rest.slice(0, atIdx);
    rest = rest.slice(atIdx + 1);
  }

  rest = rest.split('/')[0];
  let host = rest;
  let port = protocol === 'rdp' ? 3389 : protocol === 'vnc' ? 5900 : protocol === 'telnet' ? 23 : 22;

  const colonIdx = rest.lastIndexOf(':');
  if (colonIdx > 0 && /^\d+$/.test(rest.slice(colonIdx + 1))) {
    host = rest.slice(0, colonIdx);
    port = Number(rest.slice(colonIdx + 1));
  }

  if (!host) return null;
  return { protocol, host, port, username };
}

export const App: React.FC = () => {
  const popoutEntryId = useMemo(() => {
    const m = window.location.hash.match(/popout=([^&]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  }, []);

  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [credentials, setCredentials] = useState<CredentialItem[]>([]);
  const [entries, setEntries] = useState<SessionEntry[]>([]);
  const [snippets, setSnippets] = useState<SnippetItem[]>([]);
  const [portForwards, setPortForwards] = useState<PortForwardRule[]>([]);
  const [appSettings, setAppSettings] = useState<AppSettings | undefined>(undefined);
  const [runningTunnelsCount, setRunningTunnelsCount] = useState(0);
  const [autoSyncState, setAutoSyncState] = useState<{ state: 'idle' | 'syncing' | 'ok' | 'error'; message?: string }>({
    state: 'idle',
  });

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(280);

  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [resolvedPreview, setResolvedPreview] = useState<ResolvedCredentialPreview | null>(null);
  const [checks, setChecks] = useState<Record<string, CheckResult>>({});
  const [checkingIds, setCheckingIds] = useState<Set<string>>(new Set());

  const [quickProto, setQuickProto] = useState<ProtocolType>('rdp');
  const [quickInput, setQuickInput] = useState('');

  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [splitLayout, setSplitLayout] = useState<SplitLayout>('1x1');
  const [activePane, setActivePane] = useState<number>(0);
  const [activeTabByPane, setActiveTabByPane] = useState<Record<number, string | null>>({ 0: null });

  const [entryModal, setEntryModal] = useState<{ open: boolean; entry: SessionEntry | null; folderId: string | null }>({
    open: false,
    entry: null,
    folderId: null,
  });
  const [folderModal, setFolderModal] = useState<{ open: boolean; folder: FolderItem | null; parentId: string | null }>({
    open: false,
    folder: null,
    parentId: null,
  });
  const [showCredsModal, setShowCredsModal] = useState(false);
  const [showIoModal, setShowIoModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showPortForwardsModal, setShowPortForwardsModal] = useState(false);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [showNetToolsModal, setShowNetToolsModal] = useState(false);
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [toast, setToast] = useState<string>('');

  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const popoutTabIdRef = useRef<string>(makeTabId(popoutEntryId || 'pop'));

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? '' : cur));
    }, 3200);
  }, []);

  const refreshStatus = useCallback(async () => {
    const st = await window.deskVault.vault.status();
    setStatus(st);
    document.documentElement.classList.toggle('dark', st.theme !== 'light');
    return st;
  }, []);

  const refreshSnapshot = useCallback(async () => {
    const snap = await window.deskVault.vault.snapshot();
    setFolders(snap.folders);
    setCredentials(snap.credentials);
    setEntries(snap.entries);
    setSnippets(snap.snippets);
    setPortForwards(snap.portForwards || []);
    setAppSettings(snap.settings);
    setSidebarOpen(snap.settings.sidebarOpen);
    setSidebarWidth(snap.settings.sidebarWidth);
    document.documentElement.classList.toggle('dark', snap.settings.theme !== 'light');
  }, []);

  const persistSettingPatch = useCallback(async (patch: Partial<AppSettings>) => {
    try {
      const updated = await window.deskVault.vault.updateSettings(patch);
      setStatus(updated);
      setAppSettings((prev) => (prev ? { ...prev, ...patch } : prev));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!status?.unlocked || popoutEntryId) return;
    const unsubSync = window.deskVault.sync.onAutoSyncStatus((p) => {
      setAutoSyncState({ state: p.state, message: p.message });
    });
    const pollTunnels = () => {
      window.deskVault.portForward
        .statuses()
        .then((list) => setRunningTunnelsCount(list.filter((x) => x.state === 'running').length))
        .catch(() => {});
    };
    pollTunnels();
    const t = window.setInterval(pollTunnels, 5000);
    return () => {
      unsubSync();
      window.clearInterval(t);
    };
  }, [status?.unlocked, popoutEntryId]);

  useEffect(() => {
    refreshStatus().then((st) => {
      if (st.unlocked) refreshSnapshot();
    });
  }, [refreshStatus, refreshSnapshot]);

  // Hide native RDP child windows whenever any modal overlay is open
  const hasOverlay =
    entryModal.open ||
    folderModal.open ||
    showCredsModal ||
    showIoModal ||
    showSettingsModal ||
    showPortForwardsModal ||
    showBatchModal ||
    showNetToolsModal ||
    showAuditModal ||
    showPalette;
  useEffect(() => {
    window.deskVault.rdp.setOverlaysActive(hasOverlay).catch(() => {});
  }, [hasOverlay]);

  // Resolved credential preview for selected entry
  useEffect(() => {
    if (!selectedEntryId || !status?.unlocked) {
      setResolvedPreview(null);
      return;
    }
    window.deskVault.entry
      .resolvedPreview(selectedEntryId)
      .then(setResolvedPreview)
      .catch(() => setResolvedPreview(null));
  }, [selectedEntryId, entries, folders, credentials, status?.unlocked]);

  const handleConnectEntry = useCallback(
    (entry: SessionEntry, targetPane?: number) => {
      const paneCount = splitLayout === '1x1' ? 1 : splitLayout === '2x2' ? 4 : 2;
      const paneIdx = Math.min(targetPane ?? activePane, paneCount - 1);
      const tabId = makeTabId(entry.id);
      setTabs((prev) => [...prev, { tabId, entryId: entry.id, paneIndex: paneIdx }]);
      setActiveTabByPane((prev) => ({ ...prev, [paneIdx]: tabId }));
      setActivePane(paneIdx);
      setSelectedEntryId(entry.id);
    },
    [activePane, splitLayout],
  );

  // Listen to tray menu quick-connect clicks
  useEffect(() => {
    if (popoutEntryId) return;
    return window.deskVault.window.onTrayConnect((entryId) => {
      const target = entries.find((e) => e.id === entryId);
      if (target) handleConnectEntry(target);
    });
  }, [entries, handleConnectEntry, popoutEntryId]);

  const handleQuickConnectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const req = parseQuickConnectInput(quickInput, quickProto);
    if (!req) return;

    const now = Date.now();
    const quickId = `quick-${now}`;
    const quickEntry: SessionEntry = {
      id: quickId,
      folderId: null,
      sortOrder: 0,
      name: req.protocol === 'web' ? req.url || 'Quick Web' : `${req.host}:${req.port}`,
      protocol: req.protocol,
      host: req.host,
      port: req.port,
      url: req.url || '',
      credentialMode: 'none',
      credentialId: null,
      customUsername: req.username || '',
      customDomain: '',
      hasCustomPassword: false,
      hasCustomPrivateKey: false,
      config: { isolatedSession: true, dynamicResize: true, smartSizing: true, authLevel: 0 },
      tags: ['快速连接'],
      favorite: false,
      notes: '',
      lastConnectedAt: now,
      createdAt: now,
      updatedAt: now,
    };

    const paneCount = splitLayout === '1x1' ? 1 : splitLayout === '2x2' ? 4 : 2;
    const paneIdx = Math.min(activePane, paneCount - 1);
    const tabId = makeTabId(quickId);
    setTabs((prev) => [...prev, { tabId, entryId: quickId, paneIndex: paneIdx, quickEntry, quickRequest: req }]);
    setActiveTabByPane((prev) => ({ ...prev, [paneIdx]: tabId }));
    setQuickInput('');
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      lastActivityRef.current = Date.now();
      if (!status?.unlocked || popoutEntryId) return;
      if (e.ctrlKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setShowPalette((v) => !v);
      } else if (e.ctrlKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarOpen((v) => {
          const next = !v;
          persistSettingPatch({ sidebarOpen: next });
          return next;
        });
      } else if (e.ctrlKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSidebarOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 30);
      } else if (e.ctrlKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setEntryModal({ open: true, entry: null, folderId: null });
      } else if (e.ctrlKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        handleLockVault();
      }
    };
    const onActivity = () => {
      lastActivityRef.current = Date.now();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousemove', onActivity);
    window.addEventListener('mousedown', onActivity);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousemove', onActivity);
      window.removeEventListener('mousedown', onActivity);
    };
  }, [status?.unlocked, popoutEntryId]);

  // Auto-lock timer
  useEffect(() => {
    if (!status?.unlocked || !status.passwordProtected || !status.autoLockMinutes || status.autoLockMinutes <= 0) return;
    const timer = window.setInterval(() => {
      const idleMs = Date.now() - lastActivityRef.current;
      if (idleMs >= status.autoLockMinutes * 60 * 1000) {
        handleLockVault();
      }
    }, 15000);
    return () => window.clearInterval(timer);
  }, [status?.unlocked, status?.passwordProtected, status?.autoLockMinutes]);

  const handleLockVault = async () => {
    if (!status?.passwordProtected) {
      setShowSettingsModal(true);
      showToast('当前为免密模式，可在「设置 → 主密码安全」按需开启主密码');
      return;
    }
    setTabs([]);
    setActiveTabByPane({ 0: null });
    const st = await window.deskVault.vault.lock();
    setStatus(st);
  };

  const handleOpenLocalShell = useCallback(
    (shell: LocalShellType) => {
      const paneCount = splitLayout === '1x1' ? 1 : splitLayout === '2x2' ? 4 : 2;
      const paneIdx = Math.min(activePane, paneCount - 1);
      const tabId = makeTabId(`local-${shell}`);
      setTabs((prev) => [...prev, { tabId, entryId: `local-${shell}`, paneIndex: paneIdx, localShell: shell }]);
      setActiveTabByPane((prev) => ({ ...prev, [paneIdx]: tabId }));
      setActivePane(paneIdx);
    },
    [activePane, splitLayout],
  );

  const startResizeSidebar = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    let latestW = startW;
    const onMove = (ev: MouseEvent) => {
      latestW = Math.max(200, Math.min(460, startW + (ev.clientX - startX)));
      setSidebarWidth(latestW);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      persistSettingPatch({ sidebarWidth: latestW });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleCloseOtherTabs = useCallback((paneIndex: number, keepTabId: string) => {
    setTabs((prev) => prev.filter((t) => t.paneIndex !== paneIndex || t.tabId === keepTabId));
    setActiveTabByPane((prev) => ({ ...prev, [paneIndex]: keepTabId }));
  }, []);

  const handleCloseRightTabs = useCallback((paneIndex: number, fromTabId: string) => {
    setTabs((prev) => {
      const paneList = prev.filter((t) => t.paneIndex === paneIndex);
      const cutIdx = paneList.findIndex((t) => t.tabId === fromTabId);
      if (cutIdx < 0) return prev;
      const toRemove = new Set(paneList.slice(cutIdx + 1).map((t) => t.tabId));
      return prev.filter((t) => !toRemove.has(t.tabId));
    });
  }, []);

  const handleReorderTabs = useCallback((dragTabId: string, targetTabId: string | null, targetPaneIndex: number) => {
    setTabs((prev) => {
      const dragged = prev.find((t) => t.tabId === dragTabId);
      if (!dragged) return prev;
      const moved: OpenTab = { ...dragged, paneIndex: targetPaneIndex };
      const rest = prev.filter((t) => t.tabId !== dragTabId);
      if (!targetTabId) {
        return [...rest, moved];
      }
      const idx = rest.findIndex((t) => t.tabId === targetTabId);
      if (idx < 0) return [...rest, moved];
      const next = [...rest];
      next.splice(idx, 0, moved);
      return next;
    });
    setActiveTabByPane((prev) => ({ ...prev, [targetPaneIndex]: dragTabId }));
    setActivePane(targetPaneIndex);
  }, []);

  const paletteActions: PaletteAction[] = useMemo(
    () => [
      { id: 'new-entry', label: '新建远程会话', hint: 'Ctrl+N', run: () => setEntryModal({ open: true, entry: null, folderId: null }) },
      { id: 'toggle-sidebar', label: sidebarOpen ? '折叠左侧会话树' : '展开左侧会话树', hint: 'Ctrl+B', run: () => setSidebarOpen((v) => !v) },
      { id: 'local-ps', label: '打开本地 PowerShell 终端', hint: '本地终端', run: () => handleOpenLocalShell('powershell') },
      { id: 'local-cmd', label: '打开本地 CMD 终端', hint: '本地终端', run: () => handleOpenLocalShell('cmd') },
      { id: 'local-wsl', label: '打开本地 WSL 终端', hint: '本地终端', run: () => handleOpenLocalShell('wsl') },
      { id: 'port-fwd', label: '打开 SSH 端口转发管理器 (-L / -R / -D)', hint: '隧道', run: () => setShowPortForwardsModal(true) },
      { id: 'batch-exec', label: '打开多机批量脚本执行器', hint: '运维', run: () => setShowBatchModal(true) },
      { id: 'net-tools', label: '打开网络诊断与局域网扫描工具箱', hint: '网络', run: () => setShowNetToolsModal(true) },
      { id: 'creds', label: '打开个人凭据库', hint: '安全', run: () => setShowCredsModal(true) },
      { id: 'io', label: '导入 / 导出会话配置', hint: '迁移', run: () => setShowIoModal(true) },
      { id: 'audit-logs', label: '查看个人操作审计日志', hint: '日志', run: () => setShowAuditModal(true) },
      { id: 'settings', label: '打开系统设置与 WebDAV 同步', hint: '设置', run: () => setShowSettingsModal(true) },
    ],
    [sidebarOpen, handleOpenLocalShell],
  );

  const handleBatchConnect = useCallback(
    (list: SessionEntry[]) => {
      if (list.length === 0) return;
      const capped = list.slice(0, 12);
      const paneCount = splitLayout === '1x1' ? 1 : splitLayout === '2x2' ? 4 : 2;
      const newTabs: OpenTab[] = capped.map((entry, idx) => ({
        tabId: makeTabId(entry.id),
        entryId: entry.id,
        paneIndex: paneCount > 1 ? idx % paneCount : activePane,
      }));
      setTabs((prev) => [...prev, ...newTabs]);
      setActiveTabByPane((prev) => {
        const next = { ...prev };
        for (const t of newTabs) {
          next[t.paneIndex] = t.tabId;
        }
        return next;
      });
      showToast(`已批量打开 ${capped.length} 个会话`);
    },
    [activePane, splitLayout, showToast],
  );

  const handleCloseTab = useCallback((tabId: string) => {
    setTabs((prev) => {
      const next = prev.filter((t) => t.tabId !== tabId);
      setActiveTabByPane((activeMap) => {
        const updated = { ...activeMap };
        for (const [k, v] of Object.entries(updated)) {
          if (v === tabId) {
            const p = Number(k);
            const fallback = next.find((t) => t.paneIndex === p);
            updated[p] = fallback ? fallback.tabId : null;
          }
        }
        return updated;
      });
      return next;
    });
  }, []);

  const handleChangeSplitLayout = (layout: SplitLayout) => {
    const newCount = layout === '1x1' ? 1 : layout === '2x2' ? 4 : 2;
    setSplitLayout(layout);
    setActivePane((p) => Math.min(p, newCount - 1));
    setTabs((prev) =>
      prev.map((t, idx) => {
        if (newCount > 1 && prev.length > 1 && splitLayout === '1x1') {
          return { ...t, paneIndex: idx % newCount };
        }
        return { ...t, paneIndex: Math.min(t.paneIndex, newCount - 1) };
      }),
    );
  };

  const handleMoveTabToPane = (tabId: string, paneIndex: number) => {
    setTabs((prev) => prev.map((t) => (t.tabId === tabId ? { ...t, paneIndex } : t)));
    setActiveTabByPane((prev) => ({ ...prev, [paneIndex]: tabId }));
    setActivePane(paneIndex);
  };

  const handleCheckEntries = async (list: SessionEntry[]) => {
    if (list.length === 0) return;
    const ids = list.map((e) => e.id);
    setCheckingIds((prev) => new Set([...prev, ...ids]));
    try {
      const results = await window.deskVault.net.checkBatch(ids);
      setChecks((prev) => {
        const next = { ...prev };
        for (const r of results) next[r.entryId] = r;
        return next;
      });
      const onlineCount = results.filter((r) => r.tcpOpen).length;
      showToast(`在线检测完成：${onlineCount}/${results.length} 端口可达`);
    } catch (err) {
      showToast(`检测失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCheckingIds((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
    }
  };

  const handleDeleteEntry = async (entry: SessionEntry) => {
    if (!window.confirm(`确认删除会话「${entry.name}」？`)) return;
    await window.deskVault.entry.delete(entry.id);
    setTabs((prev) => prev.filter((t) => t.entryId !== entry.id));
    await refreshSnapshot();
    showToast(`已删除「${entry.name}」`);
  };

  const handleDeleteFolder = async (folder: FolderItem) => {
    if (!window.confirm(`确认删除文件夹「${folder.name}」及其内部全部子文件夹和会话？`)) return;
    await window.deskVault.folder.delete(folder.id);
    await refreshSnapshot();
    showToast(`已删除文件夹「${folder.name}」`);
  };

  if (!status) {
    return (
      <div className="h-screen w-screen bg-slate-950 text-slate-400 flex items-center justify-center text-xs">
        正在加载 DeskVault RDM...
      </div>
    );
  }

  if (!status.unlocked) {
    return (
      <LockScreen
        status={status}
        onUnlocked={async () => {
          await refreshStatus();
          await refreshSnapshot();
        }}
      />
    );
  }

  // Dedicated standalone pop-out window mode (multi-monitor)
  if (popoutEntryId) {
    const popEntry = entries.find((e) => e.id === popoutEntryId);
    if (!popEntry) {
      return (
        <div className="h-screen w-screen bg-slate-950 text-slate-400 flex items-center justify-center text-xs">
          正在加载独立会话窗口...
        </div>
      );
    }
    const tid = popoutTabIdRef.current;
    return (
      <div className="h-screen w-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
        <header className="h-[38px] app-drag flex items-center gap-2 px-3 pr-36 border-b border-slate-800 bg-slate-900 shrink-0 text-xs">
          <ProtocolBadge protocol={popEntry.protocol} />
          <span className="font-semibold truncate">{popEntry.name}</span>
          <span className="text-[11px] text-slate-500">· 独立窗口</span>
        </header>
        <div className="flex-1 min-h-0">
          {popEntry.protocol === 'rdp' && <RdpSessionView tabId={tid} entry={popEntry} visible isPopout />}
          {popEntry.protocol === 'ssh' && (
            <SshSessionView
              tabId={tid}
              entry={popEntry}
              visible
              isPopout
              snippets={snippets}
              broadcastEnabled={false}
              onToggleBroadcast={() => {}}
              onSendInput={(id, data) => window.deskVault.ssh.write(id, data).catch(() => {})}
              onSnippetsChanged={refreshSnapshot}
            />
          )}
          {popEntry.protocol === 'sftp' && <SftpSessionView tabId={tid} entry={popEntry} />}
          {popEntry.protocol === 'vnc' && <VncSessionView tabId={tid} entry={popEntry} isPopout />}
          {popEntry.protocol === 'web' && <WebSessionView entry={popEntry} />}
          {popEntry.protocol === 'telnet' && <TelnetSessionView tabId={tid} entry={popEntry} visible />}
        </div>
      </div>
    );
  }

  const selectedEntry = entries.find((e) => e.id === selectedEntryId) || null;

  return (
    <div className="h-screen w-screen flex flex-col dark:bg-slate-950 bg-slate-100 dark:text-slate-100 text-slate-900 overflow-hidden">
      {/* Custom Top Title Bar + Quick Connect */}
      <header className="h-[38px] app-drag flex items-center justify-between gap-3 px-3 pr-36 border-b dark:border-slate-800 border-slate-200 dark:bg-slate-900 bg-slate-50 shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() =>
              setSidebarOpen((v) => {
                const next = !v;
                persistSettingPatch({ sidebarOpen: next });
                return next;
              })
            }
            title="折叠/展开左侧会话树 (Ctrl+B)"
            className="app-no-drag p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200"
          >
            {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
          </button>
          <ShieldCheck className="w-4 h-4 text-sky-400" />
          <span className="text-xs font-bold tracking-wide">DeskVault RDM</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 font-medium">个人版</span>
        </div>

        {/* Quick Connect Bar */}
        <form onSubmit={handleQuickConnectSubmit} className="app-no-drag flex items-center gap-1 flex-1 max-w-md">
          <select
            value={quickProto}
            onChange={(e) => setQuickProto(e.target.value as ProtocolType)}
            className="h-6 rounded dark:bg-slate-950 bg-white border dark:border-slate-700 border-slate-300 px-1.5 text-[11px] focus:outline-none"
          >
            <option value="rdp">RDP</option>
            <option value="ssh">SSH</option>
            <option value="vnc">VNC</option>
            <option value="telnet">Telnet</option>
            <option value="web">Web</option>
          </select>
          <input
            value={quickInput}
            onChange={(e) => setQuickInput(e.target.value)}
            placeholder="快速连接：IP:端口 或 ssh://user@host（回车直连）"
            className="h-6 flex-1 min-w-0 rounded dark:bg-slate-950 bg-white border dark:border-slate-700 border-slate-300 px-2 text-[11px] placeholder-slate-500 focus:outline-none focus:border-sky-500"
          />
          <button
            type="submit"
            title="立即连接"
            className="h-6 px-2 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-medium flex items-center gap-0.5 shrink-0"
          >
            <Zap className="w-3 h-3" />
            <span>速连</span>
          </button>
        </form>

        <div className="app-no-drag hidden lg:flex items-center gap-2 text-[11px] text-slate-400 min-w-0 max-w-xs truncate">
          {selectedEntry && resolvedPreview && (
            <span className="px-1.5 py-0.5 rounded dark:bg-slate-800 bg-slate-200 text-[10px] truncate">
              {selectedEntry.name} · {resolvedPreview.sourceLabel}
            </span>
          )}
        </div>
      </header>

      {/* Main Split: Sidebar + Resize Handle + Workspace */}
      <div className="flex-1 flex min-h-0">
        {sidebarOpen && (
          <>
            <SidebarTree
              width={sidebarWidth}
              folders={folders}
              entries={entries}
              openEntryIds={new Set(tabs.map((t) => t.entryId))}
          checks={checks}
          checkingIds={checkingIds}
          selectedEntryId={selectedEntryId}
          searchInputRef={searchInputRef}
          onSelectEntry={(e) => setSelectedEntryId(e.id)}
          onConnectEntry={(e) => handleConnectEntry(e)}
          onBatchConnect={handleBatchConnect}
          onCheckEntries={handleCheckEntries}
          onCreateEntry={(fid) => setEntryModal({ open: true, entry: null, folderId: fid })}
          onEditEntry={(e) => setEntryModal({ open: true, entry: e, folderId: e.folderId })}
          onDuplicateEntry={async (e) => {
            const dup = await window.deskVault.entry.duplicate(e.id);
            await refreshSnapshot();
            showToast(`已复制会话「${dup.name}」`);
          }}
          onDeleteEntry={handleDeleteEntry}
          onMoveEntry={async (entryId, targetFolderId, sortOrder) => {
            await window.deskVault.entry.move(entryId, targetFolderId, sortOrder);
            await refreshSnapshot();
          }}
          onMoveFolder={async (folderId, targetParentId, sortOrder) => {
            try {
              await window.deskVault.folder.move(folderId, targetParentId, sortOrder);
              await refreshSnapshot();
            } catch (err) {
              showToast(err instanceof Error ? err.message : String(err));
            }
          }}
          onWakeEntry={async (e) => {
            try {
              await window.deskVault.entry.wol(e.id);
              showToast(`已向 ${e.config.wolMac} 发送 Wake-on-LAN 唤醒包`);
            } catch (err) {
              showToast(`唤醒失败：${err instanceof Error ? err.message : String(err)}`);
            }
          }}
          onToggleFavorite={async (e) => {
            await window.deskVault.entry.toggleFavorite(e.id);
            await refreshSnapshot();
          }}
          onCreateFolder={(pid) => setFolderModal({ open: true, folder: null, parentId: pid })}
          onEditFolder={(f) => setFolderModal({ open: true, folder: f, parentId: f.parentId })}
          onDeleteFolder={handleDeleteFolder}
          onCopyUsername={async (e) => {
            const ok = await window.deskVault.entry.copyUsername(e.id);
            showToast(ok ? '已复制用户名到剪贴板' : '该会话未配置用户名');
          }}
          onCopyPassword={async (e) => {
            const res = await window.deskVault.entry.copyPassword(e.id);
            if (!res.copied) showToast('该会话未配置密码');
            else if (res.clearSeconds > 0) showToast(`已复制密码，${res.clearSeconds} 秒后自动清空剪贴板`);
            else showToast('已复制密码到剪贴板');
          }}
          onOpenCredentials={() => setShowCredsModal(true)}
          onOpenImportExport={() => setShowIoModal(true)}
              onOpenSettings={() => setShowSettingsModal(true)}
              onLockVault={handleLockVault}
            />
            <div
              onMouseDown={startResizeSidebar}
              title="拖动调整左侧边栏宽度"
              className="w-1 bg-transparent hover:bg-sky-500/60 cursor-col-resize shrink-0 transition-colors"
            />
          </>
        )}

        <WorkspaceArea
          entries={entries}
          snippets={snippets}
          appSettings={appSettings}
          tabs={tabs}
          activeTabByPane={activeTabByPane}
          activePane={activePane}
          splitLayout={splitLayout}
          checks={checks}
          onSelectPane={setActivePane}
          onSelectTab={(paneIdx, tabId) => {
            setActivePane(paneIdx);
            setActiveTabByPane((prev) => ({ ...prev, [paneIdx]: tabId }));
          }}
          onCloseTab={handleCloseTab}
          onCloseOtherTabs={handleCloseOtherTabs}
          onCloseRightTabs={handleCloseRightTabs}
          onReorderTabs={handleReorderTabs}
          onChangeSplitLayout={handleChangeSplitLayout}
          onMoveTabToPane={handleMoveTabToPane}
          onConnectEntry={(e) => handleConnectEntry(e)}
          onCreateEntry={() => setEntryModal({ open: true, entry: null, folderId: null })}
          onSnippetsChanged={refreshSnapshot}
          onSettingsUpdated={persistSettingPatch}
          onOpenLocalShell={handleOpenLocalShell}
          onOpenPortForwards={() => setShowPortForwardsModal(true)}
          onOpenBatchRunner={() => setShowBatchModal(true)}
          onOpenNetworkTools={() => setShowNetToolsModal(true)}
          onOpenCommandPalette={() => setShowPalette(true)}
        />
      </div>

      {/* Bottom Status Bar */}
      <footer className="h-6 px-3 border-t dark:border-slate-800 border-slate-200 dark:bg-slate-900 bg-slate-50 text-[11px] dark:text-slate-400 text-slate-600 flex items-center justify-between shrink-0 select-none">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5">
            <span className={`w-1.5 h-1.5 rounded-full ${tabs.length > 0 ? 'bg-emerald-400' : 'bg-slate-500'}`} />
            活跃会话：{tabs.length}
          </span>
          <button
            onClick={() => setShowPortForwardsModal(true)}
            className="flex items-center gap-1 hover:text-sky-400 transition-colors"
          >
            <ArrowLeftRight className="w-3 h-3" />
            运行中隧道：{runningTunnelsCount}
          </button>
          {status.webdavAutoSync && status.webdav.url && (
            <span
              title={autoSyncState.message || 'WebDAV 自动同步已开启'}
              className={`flex items-center gap-1 ${
                autoSyncState.state === 'error'
                  ? 'text-rose-400'
                  : autoSyncState.state === 'syncing'
                    ? 'text-amber-400'
                    : 'text-emerald-400'
              }`}
            >
              <Cloud className="w-3 h-3" />
              {autoSyncState.state === 'syncing'
                ? '正在同步 WebDAV...'
                : autoSyncState.state === 'error'
                  ? 'WebDAV 同步失败'
                  : 'WebDAV 自动同步就绪'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => setShowAuditModal(true)}
            className="flex items-center gap-1 hover:text-sky-400 transition-colors"
          >
            <ClipboardList className="w-3 h-3" />
            操作日志
          </button>
          <span className="hidden sm:inline text-slate-500">Ctrl+P 命令面板 · Ctrl+B 侧边栏</span>
        </div>
      </footer>

      {/* Modals */}
      {entryModal.open && (
        <EntryModal
          entry={entryModal.entry}
          defaultFolderId={entryModal.folderId}
          folders={folders}
          credentials={credentials}
          allEntries={entries}
          onClose={() => setEntryModal({ open: false, entry: null, folderId: null })}
          onSaved={refreshSnapshot}
        />
      )}

      {folderModal.open && (
        <FolderModal
          folder={folderModal.folder}
          defaultParentId={folderModal.parentId}
          folders={folders}
          credentials={credentials}
          onClose={() => setFolderModal({ open: false, folder: null, parentId: null })}
          onSaved={refreshSnapshot}
        />
      )}

      {showCredsModal && (
        <CredentialsModal
          credentials={credentials}
          onClose={() => setShowCredsModal(false)}
          onChanged={refreshSnapshot}
        />
      )}

      {showIoModal && (
        <ImportExportModal
          onClose={() => setShowIoModal(false)}
          onImported={() => {
            refreshSnapshot();
            showToast('数据导入成功');
          }}
        />
      )}

      {showSettingsModal && (
        <SettingsModal
          status={status}
          onClose={() => setShowSettingsModal(false)}
          onStatusUpdated={(st) => {
            setStatus(st);
            document.documentElement.classList.toggle('dark', st.theme !== 'light');
          }}
          onVaultReplaced={async () => {
            setTabs([]);
            const st = await refreshStatus();
            if (st.unlocked) await refreshSnapshot();
          }}
        />
      )}

      {showPortForwardsModal && (
        <PortForwardsModal
          rules={portForwards}
          entries={entries}
          onClose={() => setShowPortForwardsModal(false)}
          onChanged={refreshSnapshot}
        />
      )}

      {showBatchModal && (
        <BatchRunnerModal entries={entries} snippets={snippets} onClose={() => setShowBatchModal(false)} />
      )}

      {showNetToolsModal && (
        <NetworkToolsModal
          folders={folders}
          onClose={() => setShowNetToolsModal(false)}
          onImported={() => {
            refreshSnapshot();
            showToast('已导入扫描发现的局域网主机');
          }}
        />
      )}

      {showAuditModal && <AuditLogModal onClose={() => setShowAuditModal(false)} />}

      {showPalette && (
        <CommandPaletteModal
          entries={entries}
          actions={paletteActions}
          onConnectEntry={(e) => handleConnectEntry(e)}
          onClose={() => setShowPalette(false)}
        />
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded-lg border border-sky-500/40 bg-slate-900/95 text-xs text-sky-200 shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
};

export default App;
