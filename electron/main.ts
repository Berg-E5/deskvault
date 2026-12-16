import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  safeStorage,
  session,
  shell,
  Tray,
} from 'electron';
import fs from 'fs';
import path from 'path';
import {
  AppSettingsUpdate,
  CredentialInput,
  FolderInput,
  LocalShellType,
  PortForwardInput,
  QuickConnectRequest,
  RdpBounds,
  SessionEntryInput,
  SnippetInput,
} from '../shared/types';
import {
  exportVaultToCsv,
  exportVaultToEncryptedPackage,
  exportVaultToJson,
  importFromFinalShellJson,
  importFromMobaXterm,
  importFromXshellFiles,
  importVaultFromCsv,
  importVaultFromEncryptedPackage,
  importVaultFromJson,
  importVaultFromRdmXml,
} from './services/importExport';
import { LocalShellManager } from './services/localShellManager';
import { checkEntriesBatch, checkEntryConnectivity } from './services/networkCheck';
import { detectLocalSubnetPrefix, pingOnce, runTraceroute, scanLanSubnet } from './services/networkTools';
import { PortForwardManager } from './services/portForwardManager';
import { RdpManager } from './services/rdpManager';
import { SshManager } from './services/sshManager';
import { SyncBackupService } from './services/syncBackup';
import { TelnetManager } from './services/telnetManager';
import { VaultService } from './services/vault';
import { VncManager } from './services/vncManager';
import { sendWakeOnLan } from './services/wol';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let clipboardTimer: NodeJS.Timeout | null = null;
let lastCopiedSecret = '';
let autoSyncTimer: NodeJS.Timeout | null = null;
let boundsSaveTimer: NodeJS.Timeout | null = null;

let vault: VaultService;
let syncBackup: SyncBackupService;
let sshManager: SshManager;
let rdpManager: RdpManager;
let vncManager: VncManager;
let localShellManager: LocalShellManager;
let telnetManager: TelnetManager;
let portForwardManager: PortForwardManager;

function resolveIconPath(): string | undefined {
  const candidates = [
    path.join(process.resourcesPath || '', 'icon.ico'),
    path.join(app.getAppPath(), 'build', 'icon.ico'),
    path.join(__dirname, '..', '..', '..', 'build', 'icon.ico'),
    path.join(process.cwd(), 'build', 'icon.ico'),
  ];
  return candidates.find((p) => p && fs.existsSync(p));
}

function getAppLoadTarget(hash?: string): { type: 'url'; value: string } | { type: 'file'; value: string; hash?: string } {
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    return { type: 'url', value: hash ? `${devUrl}#${hash}` : devUrl };
  }
  const prodHtml = path.join(__dirname, '..', '..', 'dist', 'index.html');
  return { type: 'file', value: prodHtml, hash };
}

function applyThemeToWindow(win: BrowserWindow, theme: 'dark' | 'light'): void {
  if (win.isDestroyed()) return;
  try {
    win.setTitleBarOverlay(
      theme === 'light'
        ? { color: '#f8fafc', symbolColor: '#334155', height: 38 }
        : { color: '#0f172a', symbolColor: '#cbd5e1', height: 38 },
    );
  } catch {
    // ignore
  }
}

function updateAllWindowsTheme(theme: 'dark' | 'light'): void {
  for (const w of BrowserWindow.getAllWindows()) {
    applyThemeToWindow(w, theme);
  }
}

function createWindow(): void {
  const iconPath = resolveIconPath();
  const status = vault.getStatus();
  const savedBounds = vault.getWindowBounds();

  mainWindow = new BrowserWindow({
    x: savedBounds?.x,
    y: savedBounds?.y,
    width: savedBounds?.width || 1440,
    height: savedBounds?.height || 920,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: status.theme === 'light' ? '#f8fafc' : '#0b1120',
    title: 'DeskVault RDM',
    icon: iconPath,
    titleBarStyle: 'hidden',
    titleBarOverlay:
      status.theme === 'light'
        ? { color: '#f8fafc', symbolColor: '#334155', height: 38 }
        : { color: '#0f172a', symbolColor: '#cbd5e1', height: 38 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      sandbox: false,
    },
  });

  if (savedBounds?.maximized) {
    mainWindow.maximize();
  }

  const persistBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized()) return;
    if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
    boundsSaveTimer = setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      const maximized = mainWindow.isMaximized();
      const b = maximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
      vault.saveWindowBounds({ x: b.x, y: b.y, width: b.width, height: b.height, maximized });
    }, 450);
  };
  mainWindow.on('resize', persistBounds);
  mainWindow.on('move', persistBounds);
  mainWindow.on('maximize', persistBounds);
  mainWindow.on('unmaximize', persistBounds);

  const target = getAppLoadTarget();
  if (target.type === 'url') {
    mainWindow.loadURL(target.value);
  } else {
    mainWindow.loadFile(target.value);
  }

  mainWindow.on('close', (event) => {
    if (!isQuitting && vault.getStatus().minimizeToTray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    rdpManager.closeAll();
    sshManager.closeAll();
    vncManager.closeAll();
    localShellManager.closeAll();
    telnetManager.closeAll();
    portForwardManager.stopAll();
    mainWindow = null;
  });
}

function createPopoutWindow(entryId: string): void {
  const entry = vault.getEntry(entryId);
  if (!entry) throw new Error('会话不存在');
  const iconPath = resolveIconPath();
  const status = vault.getStatus();

  const pop = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 720,
    minHeight: 480,
    backgroundColor: '#0b1120',
    title: `${entry.name} - DeskVault RDM`,
    icon: iconPath,
    titleBarStyle: 'hidden',
    titleBarOverlay:
      status.theme === 'light'
        ? { color: '#f8fafc', symbolColor: '#334155', height: 38 }
        : { color: '#0f172a', symbolColor: '#cbd5e1', height: 38 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      sandbox: false,
    },
  });

  const target = getAppLoadTarget(`popout=${encodeURIComponent(entryId)}`);
  if (target.type === 'url') {
    pop.loadURL(target.value);
  } else {
    pop.loadFile(target.value, { hash: target.hash });
  }
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function refreshTrayMenu(): void {
  if (!tray) return;
  const st = vault.getStatus();
  const items: Electron.MenuItemConstructorOptions[] = [
    { label: '显示 DeskVault RDM', click: () => showMainWindow() },
    { type: 'separator' },
  ];

  if (st.unlocked) {
    try {
      const entries = vault.listEntries();
      const favs = entries.filter((e) => e.favorite).slice(0, 10);
      const recents = [...entries]
        .filter((e) => e.lastConnectedAt)
        .sort((a, b) => (b.lastConnectedAt || 0) - (a.lastConnectedAt || 0))
        .slice(0, 8);

      if (favs.length > 0) {
        items.push({
          label: '★ 收藏直连',
          submenu: favs.map((e) => ({
            label: `[${e.protocol.toUpperCase()}] ${e.name}`,
            click: () => {
              showMainWindow();
              mainWindow?.webContents.send('tray:connect-entry', e.id);
            },
          })),
        });
      }
      if (recents.length > 0) {
        items.push({
          label: '最近连接',
          submenu: recents.map((e) => ({
            label: `[${e.protocol.toUpperCase()}] ${e.name}`,
            click: () => {
              showMainWindow();
              mainWindow?.webContents.send('tray:connect-entry', e.id);
            },
          })),
        });
      }
      if (favs.length > 0 || recents.length > 0) {
        items.push({ type: 'separator' });
      }
    } catch {
      // ignore if locked
    }
  }

  items.push({
    label: '退出 DeskVault RDM',
    click: () => {
      isQuitting = true;
      rdpManager.closeAll();
      sshManager.closeAll();
      vncManager.closeAll();
      app.quit();
    },
  });

  tray.setContextMenu(Menu.buildFromTemplate(items));
}

function setupTray(): void {
  const iconPath = resolveIconPath();
  const img = iconPath ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  tray = new Tray(img);
  tray.setToolTip('DeskVault RDM · 个人远程连接管理');
  tray.on('double-click', () => showMainWindow());
  refreshTrayMenu();
}

function scheduleClipboardAutoClear(secret: string): void {
  if (clipboardTimer) {
    clearTimeout(clipboardTimer);
    clipboardTimer = null;
  }
  const seconds = vault.getStatus().clipboardClearSeconds;
  if (!seconds || seconds <= 0) return;
  lastCopiedSecret = secret;
  clipboardTimer = setTimeout(() => {
    try {
      if (clipboard.readText() === lastCopiedSecret) {
        clipboard.clear();
      }
    } catch {
      // ignore
    }
    lastCopiedSecret = '';
    clipboardTimer = null;
  }, seconds * 1000);
}

function maybeRunAutoBackup(): void {
  try {
    const st = vault.getStatus();
    if (!st.autoBackupEnabled) return;
    const list = syncBackup.listBackups();
    const latest = list[0];
    if (!latest || Date.now() - latest.modifiedAt > 6 * 60 * 60 * 1000) {
      syncBackup.createLocalBackup('auto');
    }
  } catch {
    // non-fatal
  }
}

function applyLaunchAtStartup(enabled: boolean): void {
  try {
    if (app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: enabled });
    }
  } catch {
    // ignore in dev mode
  }
}

function scheduleAutoWebDavSync(): void {
  const st = vault.getStatus();
  if (!st.unlocked || !st.webdavAutoSync || !st.webdav.url) return;
  if (autoSyncTimer) clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(async () => {
    autoSyncTimer = null;
    try {
      mainWindow?.webContents.send('sync:auto-status', { state: 'syncing' });
      const res = await syncBackup.pushWebDav();
      vault.addAuditLog('webdav_auto_sync', 'WebDAV 自动同步', `已上传 ${(res.bytes / 1024).toFixed(1)} KB`);
      mainWindow?.webContents.send('sync:auto-status', { state: 'ok', at: Date.now() });
    } catch (err) {
      mainWindow?.webContents.send('sync:auto-status', {
        state: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }, 4000);
}

function registerIpcHandlers(): void {
  // ---- Vault & Security ----
  ipcMain.handle('vault:status', () => vault.getStatus());
  ipcMain.handle('vault:setup', (_e, password: string) => {
    const status = vault.setupMasterPassword(password);
    updateAllWindowsTheme(status.theme);
    refreshTrayMenu();
    return status;
  });
  ipcMain.handle('vault:unlock', (_e, password: string) => {
    const ok = vault.unlock(password);
    if (ok) {
      updateAllWindowsTheme(vault.getStatus().theme);
      refreshTrayMenu();
    }
    return ok;
  });
  ipcMain.handle('vault:lock', () => {
    rdpManager.closeAll();
    sshManager.closeAll();
    vncManager.closeAll();
    vault.lock();
    refreshTrayMenu();
    return vault.getStatus();
  });
  ipcMain.handle('vault:change-password', (_e, oldPwd: string, newPwd: string) => {
    vault.changeMasterPassword(oldPwd, newPwd);
    return true;
  });
  ipcMain.handle('vault:enable-password', (_e, newPwd: string) => vault.enableMasterPassword(newPwd));
  ipcMain.handle('vault:disable-password', (_e, currentPwd: string) => vault.disableMasterPassword(currentPwd));
  ipcMain.handle('vault:settings', (_e, settings: AppSettingsUpdate) => {
    const st = vault.updateSettings(settings);
    updateAllWindowsTheme(st.theme);
    if (typeof settings.launchAtStartup === 'boolean') {
      applyLaunchAtStartup(settings.launchAtStartup);
    }
    return st;
  });
  ipcMain.handle('vault:snapshot', () => vault.getSnapshot());

  // ---- Folders ----
  ipcMain.handle('folder:save', (_e, input: FolderInput) => {
    const res = vault.saveFolder(input);
    scheduleAutoWebDavSync();
    return res;
  });
  ipcMain.handle('folder:delete', (_e, id: string) => {
    vault.deleteFolder(id);
    refreshTrayMenu();
    scheduleAutoWebDavSync();
    return true;
  });
  ipcMain.handle('folder:move', (_e, folderId: string, targetParentId: string | null, sortOrder?: number) => {
    const res = vault.moveFolder(folderId, targetParentId, sortOrder);
    scheduleAutoWebDavSync();
    return res;
  });
  ipcMain.handle('folder:secrets', (_e, id: string) => vault.getFolderCustomSecrets(id));

  // ---- Credentials ----
  ipcMain.handle('cred:save', (_e, input: CredentialInput) => {
    const res = vault.saveCredential(input);
    scheduleAutoWebDavSync();
    return res;
  });
  ipcMain.handle('cred:delete', (_e, id: string) => {
    vault.deleteCredential(id);
    scheduleAutoWebDavSync();
    return true;
  });
  ipcMain.handle('cred:secrets', (_e, id: string) => vault.getCredentialSecrets(id));

  // ---- Snippets ----
  ipcMain.handle('snippet:save', (_e, input: SnippetInput) => {
    const res = vault.saveSnippet(input);
    scheduleAutoWebDavSync();
    return res;
  });
  ipcMain.handle('snippet:delete', (_e, id: string) => {
    vault.deleteSnippet(id);
    scheduleAutoWebDavSync();
    return true;
  });

  // ---- Entries ----
  ipcMain.handle('entry:save', (_e, input: SessionEntryInput) => {
    const saved = vault.saveEntry(input);
    refreshTrayMenu();
    scheduleAutoWebDavSync();
    return saved;
  });
  ipcMain.handle('entry:delete', (_e, id: string) => {
    vault.deleteEntry(id);
    refreshTrayMenu();
    scheduleAutoWebDavSync();
    return true;
  });
  ipcMain.handle('entry:duplicate', (_e, id: string) => {
    const dup = vault.duplicateEntry(id);
    refreshTrayMenu();
    scheduleAutoWebDavSync();
    return dup;
  });
  ipcMain.handle('entry:move', (_e, entryId: string, targetFolderId: string | null, sortOrder?: number) => {
    const res = vault.moveEntry(entryId, targetFolderId, sortOrder);
    scheduleAutoWebDavSync();
    return res;
  });
  ipcMain.handle('entry:toggle-favorite', (_e, id: string) => {
    const res = vault.toggleFavorite(id);
    refreshTrayMenu();
    return res;
  });
  ipcMain.handle('entry:resolved-preview', (_e, id: string) => vault.resolveEntryCredentialPreview(id));
  ipcMain.handle('entry:custom-secrets', (_e, id: string) => vault.getEntryCustomSecrets(id));
  ipcMain.handle('entry:copy-password', (_e, id: string) => {
    const creds = vault.resolveEntryCredentials(id);
    if (!creds.password) return { copied: false, clearSeconds: 0 };
    clipboard.writeText(creds.password);
    scheduleClipboardAutoClear(creds.password);
    return { copied: true, clearSeconds: vault.getStatus().clipboardClearSeconds };
  });
  ipcMain.handle('entry:copy-username', (_e, id: string) => {
    const creds = vault.resolveEntryCredentials(id);
    if (!creds.username) return false;
    const text = creds.domain ? `${creds.domain}\\${creds.username}` : creds.username;
    clipboard.writeText(text);
    return true;
  });
  ipcMain.handle('entry:wol', async (_e, id: string) => {
    const entry = vault.getEntry(id);
    if (!entry) throw new Error('会话不存在');
    if (!entry.config.wolMac) throw new Error('该会话未配置 MAC 地址');
    await sendWakeOnLan(entry.config.wolMac, entry.config.wolBroadcast);
    vault.addAuditLog('wol', entry.name, `MAC ${entry.config.wolMac}`);
    return true;
  });

  // ---- Audit Logs & Image Picker ----
  ipcMain.handle('audit:list', (_e, limit?: number) => vault.listAuditLogs(limit));
  ipcMain.handle('audit:clear', () => {
    vault.clearAuditLogs();
    return true;
  });
  ipcMain.handle('dialog:pick-image', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    const res = await dialog.showOpenDialog(win || (undefined as never), {
      title: '选择终端背景图片',
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return { canceled: true };
    const p = res.filePaths[0];
    const buf = fs.readFileSync(p);
    const ext = path.extname(p).slice(1).toLowerCase() || 'png';
    const mime = ext === 'jpg' ? 'jpeg' : ext;
    return { canceled: false, dataUrl: `data:image/${mime};base64,${buf.toString('base64')}` };
  });

  // ---- Pop-out Window ----
  ipcMain.handle('window:popout', (_e, entryId: string) => {
    createPopoutWindow(entryId);
    return true;
  });

  // ---- RDP ----
  ipcMain.handle('rdp:start', async (e, tabId: string, entryId: string, bounds: RdpBounds, quick?: QuickConnectRequest) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    if (!win) throw new Error('主窗口不可用');
    await rdpManager.startSession(win, tabId, entryId, bounds, quick);
    const entry = quick ? null : vault.getEntry(entryId);
    vault.addAuditLog('connect_rdp', entry ? entry.name : '快速连接 RDP', '');
    refreshTrayMenu();
    return true;
  });
  ipcMain.handle('rdp:bounds', (_e, tabId: string, bounds: RdpBounds) => {
    rdpManager.updateBounds(tabId, bounds);
    return true;
  });
  ipcMain.handle('rdp:overlays', (e, active: boolean) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    if (win) rdpManager.setOverlaysActive(win.id, active);
    return true;
  });
  ipcMain.handle('rdp:focus', (_e, tabId: string) => {
    rdpManager.focusSession(tabId);
    return true;
  });
  ipcMain.handle('rdp:fullscreen', (_e, tabId: string, fullscreen: boolean) => {
    rdpManager.setFullscreen(tabId, fullscreen);
    return true;
  });
  ipcMain.handle('rdp:send-keys', (_e, tabId: string, combo: string) => {
    rdpManager.sendKeys(tabId, combo);
    return true;
  });
  ipcMain.handle('rdp:resolution', (_e, tabId: string, width: number, height: number) => {
    rdpManager.setResolution(tabId, width, height);
    return true;
  });
  ipcMain.handle('rdp:screenshot', (_e, tabId: string, saveFile?: boolean) =>
    rdpManager.captureScreenshot(tabId, Boolean(saveFile)),
  );
  ipcMain.handle('rdp:close', (_e, tabId: string) => {
    rdpManager.closeSession(tabId);
    return true;
  });
  ipcMain.handle('rdp:external-mstsc', (_e, entryId: string) => {
    rdpManager.launchExternalMstsc(entryId);
    return true;
  });

  // ---- SSH & SFTP ----
  ipcMain.handle('ssh:open', async (e, tabId: string, entryId: string, cols: number, rows: number, quick?: QuickConnectRequest) => {
    await sshManager.openShell(tabId, entryId, cols, rows, e.sender.id, quick);
    const entry = quick ? null : vault.getEntry(entryId);
    vault.addAuditLog('connect_ssh', entry ? entry.name : '快速连接 SSH', '');
    refreshTrayMenu();
  });
  ipcMain.handle('ssh:write', (_e, tabId: string, data: string) => {
    sshManager.writeShell(tabId, data);
  });
  ipcMain.handle('ssh:resize', (_e, tabId: string, cols: number, rows: number) => {
    sshManager.resizeShell(tabId, cols, rows);
  });
  ipcMain.handle('ssh:close', (_e, tabId: string) => {
    sshManager.closeSession(tabId);
  });
  ipcMain.handle('ssh:monitor', (_e, tabId: string) => sshManager.getMonitorSnapshot(tabId));
  ipcMain.handle('ssh:kill-proc', (_e, tabId: string, pid: number) => sshManager.killRemoteProcess(tabId, pid));
  ipcMain.handle('ssh:docker-list', (_e, tabId: string) => sshManager.listDockerContainers(tabId));
  ipcMain.handle('ssh:docker-action', (_e, tabId: string, containerId: string, action: 'start' | 'stop' | 'restart') => {
    vault.addAuditLog('docker_action', containerId, `docker ${action}`);
    return sshManager.dockerAction(tabId, containerId, action);
  });
  ipcMain.handle('ssh:docker-logs', (_e, tabId: string, containerId: string, tail?: number) =>
    sshManager.dockerLogs(tabId, containerId, tail),
  );
  ipcMain.handle('sftp:realpath', (_e, tabId: string, candidatePath: string) =>
    sshManager.resolveRemotePath(tabId, candidatePath),
  );
  ipcMain.handle('sftp:open', (e, tabId: string, entryId: string) => sshManager.openSftp(tabId, entryId, e.sender.id));
  ipcMain.handle('sftp:list', (_e, tabId: string, remotePath: string) => sshManager.listSftpDir(tabId, remotePath));
  ipcMain.handle('sftp:read-text', (_e, tabId: string, remotePath: string) =>
    sshManager.readSftpText(tabId, remotePath),
  );
  ipcMain.handle('sftp:write-text', async (_e, tabId: string, remotePath: string, content: string) => {
    await sshManager.writeSftpText(tabId, remotePath, content);
    vault.addAuditLog('sftp_edit', remotePath, `保存 ${content.length} 字符`);
  });
  ipcMain.handle('sftp:mkdir', (_e, tabId: string, remotePath: string) => sshManager.mkdirSftp(tabId, remotePath));
  ipcMain.handle('sftp:rename', (_e, tabId: string, oldPath: string, newPath: string) =>
    sshManager.renameSftp(tabId, oldPath, newPath),
  );
  ipcMain.handle('sftp:delete', (_e, tabId: string, remotePath: string, isDir: boolean) =>
    sshManager.deleteSftp(tabId, remotePath, isDir),
  );
  ipcMain.handle('sftp:download', (e, tabId: string, remotePath: string, targetLocalDir?: string) =>
    sshManager.downloadSftpFile(tabId, remotePath, BrowserWindow.fromWebContents(e.sender), targetLocalDir),
  );
  ipcMain.handle('sftp:upload', (e, tabId: string, remoteDir: string, localPaths?: string[]) =>
    sshManager.uploadSftpFiles(tabId, remoteDir, localPaths, BrowserWindow.fromWebContents(e.sender)),
  );
  ipcMain.handle('sftp:upload-folder', (e, tabId: string, remoteDir: string, localDir?: string) =>
    sshManager.uploadSftpFolder(tabId, remoteDir, localDir, BrowserWindow.fromWebContents(e.sender), e.sender.id),
  );
  ipcMain.handle('sftp:download-folder', (e, tabId: string, remoteDir: string, targetLocalParent?: string) =>
    sshManager.downloadSftpFolder(tabId, remoteDir, targetLocalParent, BrowserWindow.fromWebContents(e.sender), e.sender.id),
  );
  ipcMain.handle('fs:list-local', (_e, dirPath?: string) => sshManager.listLocalDir(dirPath));
  ipcMain.handle('ssh:batch-exec', async (_e, entryIds: string[], command: string) => {
    const res = await sshManager.runBatchCommand(entryIds, command);
    vault.addAuditLog('batch_exec', `${entryIds.length} 台主机`, command.slice(0, 120));
    return res;
  });
  ipcMain.handle('ssh:export-log', async (e, defaultName: string, content: string) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    const saveRes = await dialog.showSaveDialog(win || (undefined as never), {
      title: '导出终端会话日志',
      defaultPath: `${defaultName.replace(/[\\/:*?"<>|]/g, '_')}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.log`,
      filters: [{ name: 'Log 文件', extensions: ['log', 'txt'] }],
    });
    if (saveRes.canceled || !saveRes.filePath) return { canceled: true };
    fs.writeFileSync(saveRes.filePath, content, 'utf8');
    return { canceled: false, filePath: saveRes.filePath };
  });

  // ---- Local ConPTY Shell ----
  ipcMain.handle('local-shell:open', (e, tabId: string, shellType: LocalShellType, cols: number, rows: number) => {
    localShellManager.open(tabId, shellType, cols, rows, e.sender.id);
    return true;
  });
  ipcMain.handle('local-shell:write', (_e, tabId: string, data: string) => {
    localShellManager.write(tabId, data);
  });
  ipcMain.handle('local-shell:resize', (_e, tabId: string, cols: number, rows: number) => {
    localShellManager.resize(tabId, cols, rows);
  });
  ipcMain.handle('local-shell:close', (_e, tabId: string) => {
    localShellManager.close(tabId);
  });

  // ---- Telnet ----
  ipcMain.handle(
    'telnet:open',
    (e, tabId: string, entryId: string, cols: number, rows: number, quick?: QuickConnectRequest) => {
      telnetManager.open(tabId, entryId, cols, rows, e.sender.id, quick);
      return true;
    },
  );
  ipcMain.handle('telnet:write', (_e, tabId: string, data: string) => {
    telnetManager.write(tabId, data);
  });
  ipcMain.handle('telnet:resize', (_e, tabId: string, cols: number, rows: number) => {
    telnetManager.resize(tabId, cols, rows);
  });
  ipcMain.handle('telnet:close', (_e, tabId: string) => {
    telnetManager.close(tabId);
  });

  // ---- Port Forwarding Rules ----
  ipcMain.handle('pf:save', (_e, input: PortForwardInput) => vault.savePortForward(input));
  ipcMain.handle('pf:delete', (_e, id: string) => {
    portForwardManager.stopRule(id);
    vault.deletePortForward(id);
    return true;
  });
  ipcMain.handle('pf:statuses', () => portForwardManager.getAllStatuses());
  ipcMain.handle('pf:start', async (_e, id: string) => {
    const res = await portForwardManager.startRule(id);
    const rule = vault.listPortForwards().find((r) => r.id === id);
    vault.addAuditLog('port_forward_start', rule?.name || id, '');
    return res;
  });
  ipcMain.handle('pf:stop', (_e, id: string) => {
    portForwardManager.stopRule(id);
    return true;
  });

  // ---- Network Tools (Continuous Ping, Traceroute, LAN Scanner) ----
  ipcMain.handle('net:ping-once', (_e, host: string) => pingOnce(host));
  ipcMain.handle('net:traceroute', (_e, host: string) => runTraceroute(host));
  ipcMain.handle('net:local-subnet', () => detectLocalSubnetPrefix());
  ipcMain.handle('net:scan-lan', (_e, prefix?: string) => scanLanSubnet(prefix));

  // ---- VNC ----
  ipcMain.handle('vnc:start', async (_e, tabId: string, entryId: string, quick?: QuickConnectRequest) => {
    const res = await vncManager.startBridge(tabId, entryId, quick);
    refreshTrayMenu();
    return res;
  });
  ipcMain.handle('vnc:close', (_e, tabId: string) => {
    vncManager.closeBridge(tabId);
  });

  // ---- Web Sessions ----
  ipcMain.handle(
    'web:configure',
    async (_e, opts: { entryId?: string; partition: string; proxyRules?: string; ignoreCertErrors?: boolean }) => {
      const ses = session.fromPartition(opts.partition);
      if (opts.proxyRules && opts.proxyRules.trim()) {
        await ses.setProxy({ proxyRules: opts.proxyRules.trim() });
      } else {
        await ses.setProxy({ mode: 'system' });
      }
      if (opts.ignoreCertErrors) {
        ses.setCertificateVerifyProc((_req, cb) => cb(0));
      } else {
        ses.setCertificateVerifyProc((_req, cb) => cb(-3));
      }
      if (opts.entryId && !opts.entryId.startsWith('quick-')) {
        vault.markEntryConnected(opts.entryId);
        refreshTrayMenu();
      }
      return true;
    },
  );
  ipcMain.handle('web:clear-partition', async (_e, partition: string) => {
    const ses = session.fromPartition(partition);
    await ses.clearStorageData();
    await ses.clearCache();
    return true;
  });
  ipcMain.handle('web:autofill-creds', (_e, entryId: string) => {
    const creds = vault.resolveEntryCredentials(entryId);
    return { username: creds.username, password: creds.password };
  });

  // ---- Network Diagnostics ----
  ipcMain.handle('net:check-entry', (_e, entryId: string) => {
    const entry = vault.getEntry(entryId);
    if (!entry) throw new Error('会话不存在');
    return checkEntryConnectivity(entry);
  });
  ipcMain.handle('net:check-batch', (_e, entryIds: string[]) => {
    const entries = entryIds
      .map((id) => vault.getEntry(id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    return checkEntriesBatch(entries);
  });

  // ---- Import / Export ----
  ipcMain.handle('io:export', async (e, format: 'json' | 'csv' | 'encrypted', includeSecrets: boolean, password?: string) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    const ext = format === 'encrypted' ? 'dvault' : format === 'json' ? 'json' : 'csv';
    const saveRes = await dialog.showSaveDialog(win || (undefined as never), {
      title: `导出会话 (${ext.toUpperCase()})`,
      defaultPath: `deskvault-backup-${new Date().toISOString().slice(0, 10)}.${ext}`,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (saveRes.canceled || !saveRes.filePath) {
      return { canceled: true };
    }
    const content =
      format === 'encrypted'
        ? exportVaultToEncryptedPackage(vault, password || '')
        : format === 'json'
          ? exportVaultToJson(vault, includeSecrets)
          : exportVaultToCsv(vault, includeSecrets);
    fs.writeFileSync(saveRes.filePath, content, 'utf8');
    return { canceled: false, filePath: saveRes.filePath };
  });

  ipcMain.handle(
    'io:import',
    async (e, format: 'json' | 'csv' | 'rdm' | 'encrypted' | 'finalshell' | 'xshell' | 'mobaxterm', password?: string) => {
      const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
      const multi = format === 'finalshell' || format === 'xshell';
      const filtersMap: Record<string, Electron.FileFilter[]> = {
        json: [{ name: 'DeskVault JSON', extensions: ['json'] }],
        encrypted: [{ name: 'DeskVault 加密备份包', extensions: ['dvault', 'json'] }],
        csv: [{ name: 'CSV 文件', extensions: ['csv', 'txt'] }],
        rdm: [{ name: 'Devolutions RDM 导出文件', extensions: ['rdm', 'xml'] }],
        finalshell: [{ name: 'FinalShell JSON 配置', extensions: ['json'] }],
        xshell: [{ name: 'Xshell 会话文件', extensions: ['xsh'] }],
        mobaxterm: [{ name: 'MobaXterm 会话文件', extensions: ['mxtsessions', 'ini', 'txt'] }],
      };

      const openRes = await dialog.showOpenDialog(win || (undefined as never), {
        title: '选择要导入的文件',
        properties: multi ? ['openFile', 'multiSelections'] : ['openFile'],
        filters: filtersMap[format],
      });
      if (openRes.canceled || openRes.filePaths.length === 0) {
        return { canceled: true };
      }

      let summary;
      if (format === 'finalshell') {
        const files = openRes.filePaths.map((p) => ({ name: path.basename(p), content: fs.readFileSync(p, 'utf8') }));
        summary = importFromFinalShellJson(vault, files);
      } else if (format === 'xshell') {
        const files = openRes.filePaths.map((p) => ({ name: path.basename(p), content: fs.readFileSync(p, 'utf8') }));
        summary = importFromXshellFiles(vault, files);
      } else {
        const content = fs.readFileSync(openRes.filePaths[0], 'utf8');
        summary =
          format === 'encrypted'
            ? importVaultFromEncryptedPackage(vault, content, password || '')
            : format === 'json'
              ? importVaultFromJson(vault, content)
              : format === 'csv'
                ? importVaultFromCsv(vault, content)
                : format === 'mobaxterm'
                  ? importFromMobaXterm(vault, content)
                  : importVaultFromRdmXml(vault, content);
      }
      refreshTrayMenu();
      return { canceled: false, summary };
    },
  );

  // ---- Sync & Local Backups ----
  ipcMain.handle('backup:list', () => ({ dir: syncBackup.getBackupDir(), items: syncBackup.listBackups() }));
  ipcMain.handle('backup:create', () => syncBackup.createLocalBackup('manual'));
  ipcMain.handle('backup:restore', async (_e, backupPath: string) => {
    await syncBackup.restoreLocalBackup(backupPath);
    refreshTrayMenu();
    return vault.getStatus();
  });
  ipcMain.handle('backup:open-dir', () => shell.openPath(syncBackup.getBackupDir()));
  ipcMain.handle('webdav:test', () => syncBackup.testWebDav());
  ipcMain.handle('webdav:push', () => syncBackup.pushWebDav());
  ipcMain.handle('webdav:pull', async () => {
    const res = await syncBackup.pullWebDav();
    refreshTrayMenu();
    return { ...res, status: vault.getStatus() };
  });
}

app.whenReady().then(async () => {
  const keyProtector = {
    protect: (rawHex: string) => {
      try {
        if (safeStorage.isEncryptionAvailable()) {
          return `dpapi:${safeStorage.encryptString(rawHex).toString('base64')}`;
        }
      } catch {
        // fallback below
      }
      return `plain:${rawHex}`;
    },
    unprotect: (stored: string) => {
      if (stored.startsWith('dpapi:')) {
        return safeStorage.decryptString(Buffer.from(stored.slice(6), 'base64'));
      }
      return stored.startsWith('plain:') ? stored.slice(6) : stored;
    },
  };

  vault = new VaultService(app.getPath('userData'), keyProtector);
  await vault.init();
  syncBackup = new SyncBackupService(app.getPath('userData'), vault);
  maybeRunAutoBackup();

  sshManager = new SshManager(vault);
  rdpManager = new RdpManager(vault, sshManager);
  vncManager = new VncManager(vault, sshManager);
  localShellManager = new LocalShellManager();
  telnetManager = new TelnetManager(vault);
  portForwardManager = new PortForwardManager(vault, sshManager);
  registerIpcHandlers();
  createWindow();
  setupTray();

  app.on('activate', () => {
    showMainWindow();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('window-all-closed', () => {
  if (isQuitting || !vault?.getStatus().minimizeToTray) {
    rdpManager?.closeAll();
    sshManager?.closeAll();
    vncManager?.closeAll();
    if (process.platform !== 'darwin') {
      app.quit();
    }
  }
});
