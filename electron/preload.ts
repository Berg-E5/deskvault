import { contextBridge, ipcRenderer } from 'electron';
import {
  AppSettingsUpdate,
  AuditLogItem,
  BackupFileInfo,
  BatchExecResult,
  CheckResult,
  CredentialInput,
  CredentialItem,
  DiscoveredHost,
  DockerContainerItem,
  FolderInput,
  FolderItem,
  ImportSummary,
  LocalFileEntry,
  LocalShellType,
  PortForwardInput,
  PortForwardRule,
  PortForwardRuntimeStatus,
  QuickConnectRequest,
  RdpBounds,
  RdpEventPayload,
  ResolvedCredentialPreview,
  ServerMonitorSnapshot,
  SessionEntry,
  SessionEntryInput,
  SftpFileEntry,
  SnippetInput,
  SnippetItem,
  SshDataPayload,
  SshStatusPayload,
  TransferProgressPayload,
  VaultSnapshot,
  VaultStatus,
} from '../shared/types';

const api = {
  vault: {
    status: (): Promise<VaultStatus> => ipcRenderer.invoke('vault:status'),
    setup: (password: string): Promise<VaultStatus> => ipcRenderer.invoke('vault:setup', password),
    unlock: (password: string): Promise<boolean> => ipcRenderer.invoke('vault:unlock', password),
    lock: (): Promise<VaultStatus> => ipcRenderer.invoke('vault:lock'),
    changePassword: (oldPwd: string, newPwd: string): Promise<boolean> =>
      ipcRenderer.invoke('vault:change-password', oldPwd, newPwd),
    enablePassword: (newPwd: string): Promise<VaultStatus> => ipcRenderer.invoke('vault:enable-password', newPwd),
    disablePassword: (currentPwd: string): Promise<VaultStatus> =>
      ipcRenderer.invoke('vault:disable-password', currentPwd),
    updateSettings: (settings: AppSettingsUpdate): Promise<VaultStatus> =>
      ipcRenderer.invoke('vault:settings', settings),
    snapshot: (): Promise<VaultSnapshot> => ipcRenderer.invoke('vault:snapshot'),
  },
  folder: {
    save: (input: FolderInput): Promise<FolderItem> => ipcRenderer.invoke('folder:save', input),
    delete: (id: string): Promise<boolean> => ipcRenderer.invoke('folder:delete', id),
    move: (folderId: string, targetParentId: string | null, sortOrder?: number): Promise<FolderItem> =>
      ipcRenderer.invoke('folder:move', folderId, targetParentId, sortOrder),
    secrets: (id: string): Promise<{ password: string; privateKey: string; passphrase: string }> =>
      ipcRenderer.invoke('folder:secrets', id),
  },
  cred: {
    save: (input: CredentialInput): Promise<CredentialItem> => ipcRenderer.invoke('cred:save', input),
    delete: (id: string): Promise<boolean> => ipcRenderer.invoke('cred:delete', id),
    secrets: (id: string): Promise<{ password: string; privateKey: string; passphrase: string }> =>
      ipcRenderer.invoke('cred:secrets', id),
  },
  snippet: {
    save: (input: SnippetInput): Promise<SnippetItem> => ipcRenderer.invoke('snippet:save', input),
    delete: (id: string): Promise<boolean> => ipcRenderer.invoke('snippet:delete', id),
  },
  entry: {
    save: (input: SessionEntryInput): Promise<SessionEntry> => ipcRenderer.invoke('entry:save', input),
    delete: (id: string): Promise<boolean> => ipcRenderer.invoke('entry:delete', id),
    duplicate: (id: string): Promise<SessionEntry> => ipcRenderer.invoke('entry:duplicate', id),
    move: (entryId: string, targetFolderId: string | null, sortOrder?: number): Promise<SessionEntry> =>
      ipcRenderer.invoke('entry:move', entryId, targetFolderId, sortOrder),
    toggleFavorite: (id: string): Promise<SessionEntry> => ipcRenderer.invoke('entry:toggle-favorite', id),
    resolvedPreview: (id: string): Promise<ResolvedCredentialPreview> =>
      ipcRenderer.invoke('entry:resolved-preview', id),
    customSecrets: (id: string): Promise<{ password: string; privateKey: string; passphrase: string }> =>
      ipcRenderer.invoke('entry:custom-secrets', id),
    copyPassword: (id: string): Promise<{ copied: boolean; clearSeconds: number }> =>
      ipcRenderer.invoke('entry:copy-password', id),
    copyUsername: (id: string): Promise<boolean> => ipcRenderer.invoke('entry:copy-username', id),
    wol: (id: string): Promise<boolean> => ipcRenderer.invoke('entry:wol', id),
  },
  window: {
    popout: (entryId: string): Promise<boolean> => ipcRenderer.invoke('window:popout', entryId),
    onTrayConnect: (cb: (entryId: string) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, entryId: string) => cb(entryId);
      ipcRenderer.on('tray:connect-entry', listener);
      return () => ipcRenderer.removeListener('tray:connect-entry', listener);
    },
  },
  rdp: {
    start: (tabId: string, entryId: string, bounds: RdpBounds, quick?: QuickConnectRequest): Promise<boolean> =>
      ipcRenderer.invoke('rdp:start', tabId, entryId, bounds, quick),
    bounds: (tabId: string, bounds: RdpBounds): Promise<boolean> => ipcRenderer.invoke('rdp:bounds', tabId, bounds),
    setOverlaysActive: (active: boolean): Promise<boolean> => ipcRenderer.invoke('rdp:overlays', active),
    focus: (tabId: string): Promise<boolean> => ipcRenderer.invoke('rdp:focus', tabId),
    fullscreen: (tabId: string, fullscreen: boolean): Promise<boolean> =>
      ipcRenderer.invoke('rdp:fullscreen', tabId, fullscreen),
    sendKeys: (tabId: string, combo: string): Promise<boolean> => ipcRenderer.invoke('rdp:send-keys', tabId, combo),
    setResolution: (tabId: string, width: number, height: number): Promise<boolean> =>
      ipcRenderer.invoke('rdp:resolution', tabId, width, height),
    screenshot: (tabId: string, saveFile?: boolean): Promise<{ copied: boolean; savedPath?: string }> =>
      ipcRenderer.invoke('rdp:screenshot', tabId, saveFile),
    close: (tabId: string): Promise<boolean> => ipcRenderer.invoke('rdp:close', tabId),
    launchExternalMstsc: (entryId: string): Promise<boolean> => ipcRenderer.invoke('rdp:external-mstsc', entryId),
    onEvent: (cb: (payload: RdpEventPayload) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, payload: RdpEventPayload) => cb(payload);
      ipcRenderer.on('rdp:event', listener);
      return () => ipcRenderer.removeListener('rdp:event', listener);
    },
  },
  ssh: {
    open: (
      tabId: string,
      entryId: string,
      cols: number,
      rows: number,
      quick?: QuickConnectRequest,
    ): Promise<void> => ipcRenderer.invoke('ssh:open', tabId, entryId, cols, rows, quick),
    write: (tabId: string, data: string): Promise<void> => ipcRenderer.invoke('ssh:write', tabId, data),
    resize: (tabId: string, cols: number, rows: number): Promise<void> =>
      ipcRenderer.invoke('ssh:resize', tabId, cols, rows),
    close: (tabId: string): Promise<void> => ipcRenderer.invoke('ssh:close', tabId),
    monitor: (tabId: string): Promise<ServerMonitorSnapshot> => ipcRenderer.invoke('ssh:monitor', tabId),
    killProcess: (tabId: string, pid: number): Promise<void> => ipcRenderer.invoke('ssh:kill-proc', tabId, pid),
    dockerList: (tabId: string): Promise<{ available: boolean; containers: DockerContainerItem[] }> =>
      ipcRenderer.invoke('ssh:docker-list', tabId),
    dockerAction: (tabId: string, containerId: string, action: 'start' | 'stop' | 'restart'): Promise<string> =>
      ipcRenderer.invoke('ssh:docker-action', tabId, containerId, action),
    dockerLogs: (tabId: string, containerId: string, tail?: number): Promise<string> =>
      ipcRenderer.invoke('ssh:docker-logs', tabId, containerId, tail),
    batchExec: (entryIds: string[], command: string): Promise<BatchExecResult[]> =>
      ipcRenderer.invoke('ssh:batch-exec', entryIds, command),
    exportLog: (defaultName: string, content: string): Promise<{ canceled: boolean; filePath?: string }> =>
      ipcRenderer.invoke('ssh:export-log', defaultName, content),
    onData: (cb: (payload: SshDataPayload) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, payload: SshDataPayload) => cb(payload);
      ipcRenderer.on('ssh:data', listener);
      return () => ipcRenderer.removeListener('ssh:data', listener);
    },
    onStatus: (cb: (payload: SshStatusPayload) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, payload: SshStatusPayload) => cb(payload);
      ipcRenderer.on('ssh:status', listener);
      return () => ipcRenderer.removeListener('ssh:status', listener);
    },
  },
  sftp: {
    open: (tabId: string, entryId: string): Promise<string> => ipcRenderer.invoke('sftp:open', tabId, entryId),
    realpath: (tabId: string, candidatePath: string): Promise<string | null> =>
      ipcRenderer.invoke('sftp:realpath', tabId, candidatePath),
    list: (tabId: string, remotePath: string): Promise<SftpFileEntry[]> =>
      ipcRenderer.invoke('sftp:list', tabId, remotePath),
    readText: (tabId: string, remotePath: string): Promise<string> =>
      ipcRenderer.invoke('sftp:read-text', tabId, remotePath),
    writeText: (tabId: string, remotePath: string, content: string): Promise<void> =>
      ipcRenderer.invoke('sftp:write-text', tabId, remotePath, content),
    mkdir: (tabId: string, remotePath: string): Promise<void> => ipcRenderer.invoke('sftp:mkdir', tabId, remotePath),
    rename: (tabId: string, oldPath: string, newPath: string): Promise<void> =>
      ipcRenderer.invoke('sftp:rename', tabId, oldPath, newPath),
    delete: (tabId: string, remotePath: string, isDir: boolean): Promise<void> =>
      ipcRenderer.invoke('sftp:delete', tabId, remotePath, isDir),
    download: (
      tabId: string,
      remotePath: string,
      targetLocalDir?: string,
    ): Promise<{ canceled: boolean; localPath?: string }> =>
      ipcRenderer.invoke('sftp:download', tabId, remotePath, targetLocalDir),
    upload: (tabId: string, remoteDir: string, localPaths?: string[]): Promise<{ uploaded: string[] }> =>
      ipcRenderer.invoke('sftp:upload', tabId, remoteDir, localPaths),
    uploadFolder: (
      tabId: string,
      remoteDir: string,
      localDir?: string,
    ): Promise<{ canceled: boolean; uploadedCount: number }> =>
      ipcRenderer.invoke('sftp:upload-folder', tabId, remoteDir, localDir),
    downloadFolder: (
      tabId: string,
      remoteDir: string,
      targetLocalParent?: string,
    ): Promise<{ canceled: boolean; downloadedCount: number; localPath?: string }> =>
      ipcRenderer.invoke('sftp:download-folder', tabId, remoteDir, targetLocalParent),
    onProgress: (cb: (payload: TransferProgressPayload) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, payload: TransferProgressPayload) => cb(payload);
      ipcRenderer.on('sftp:progress', listener);
      return () => ipcRenderer.removeListener('sftp:progress', listener);
    },
    listLocal: (dirPath?: string): Promise<{ currentPath: string; drives: string[]; files: LocalFileEntry[] }> =>
      ipcRenderer.invoke('fs:list-local', dirPath),
  },
  localShell: {
    open: (tabId: string, shellType: LocalShellType, cols: number, rows: number): Promise<boolean> =>
      ipcRenderer.invoke('local-shell:open', tabId, shellType, cols, rows),
    write: (tabId: string, data: string): Promise<void> => ipcRenderer.invoke('local-shell:write', tabId, data),
    resize: (tabId: string, cols: number, rows: number): Promise<void> =>
      ipcRenderer.invoke('local-shell:resize', tabId, cols, rows),
    close: (tabId: string): Promise<void> => ipcRenderer.invoke('local-shell:close', tabId),
    onData: (cb: (payload: { tabId: string; data: string }) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, payload: { tabId: string; data: string }) => cb(payload);
      ipcRenderer.on('local-shell:data', listener);
      return () => ipcRenderer.removeListener('local-shell:data', listener);
    },
    onExit: (cb: (payload: { tabId: string }) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, payload: { tabId: string }) => cb(payload);
      ipcRenderer.on('local-shell:exit', listener);
      return () => ipcRenderer.removeListener('local-shell:exit', listener);
    },
  },
  telnet: {
    open: (
      tabId: string,
      entryId: string,
      cols: number,
      rows: number,
      quick?: QuickConnectRequest,
    ): Promise<boolean> => ipcRenderer.invoke('telnet:open', tabId, entryId, cols, rows, quick),
    write: (tabId: string, data: string): Promise<void> => ipcRenderer.invoke('telnet:write', tabId, data),
    resize: (tabId: string, cols: number, rows: number): Promise<void> =>
      ipcRenderer.invoke('telnet:resize', tabId, cols, rows),
    close: (tabId: string): Promise<void> => ipcRenderer.invoke('telnet:close', tabId),
    onData: (cb: (payload: SshDataPayload) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, payload: SshDataPayload) => cb(payload);
      ipcRenderer.on('telnet:data', listener);
      return () => ipcRenderer.removeListener('telnet:data', listener);
    },
    onStatus: (cb: (payload: SshStatusPayload) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, payload: SshStatusPayload) => cb(payload);
      ipcRenderer.on('telnet:status', listener);
      return () => ipcRenderer.removeListener('telnet:status', listener);
    },
  },
  portForward: {
    save: (input: PortForwardInput): Promise<PortForwardRule> => ipcRenderer.invoke('pf:save', input),
    delete: (id: string): Promise<boolean> => ipcRenderer.invoke('pf:delete', id),
    statuses: (): Promise<PortForwardRuntimeStatus[]> => ipcRenderer.invoke('pf:statuses'),
    start: (id: string): Promise<PortForwardRuntimeStatus> => ipcRenderer.invoke('pf:start', id),
    stop: (id: string): Promise<boolean> => ipcRenderer.invoke('pf:stop', id),
  },
  vnc: {
    start: (
      tabId: string,
      entryId: string,
      quick?: QuickConnectRequest,
    ): Promise<{ wsUrl: string; password: string }> => ipcRenderer.invoke('vnc:start', tabId, entryId, quick),
    close: (tabId: string): Promise<void> => ipcRenderer.invoke('vnc:close', tabId),
  },
  web: {
    configure: (opts: {
      entryId?: string;
      partition: string;
      proxyRules?: string;
      ignoreCertErrors?: boolean;
    }): Promise<boolean> => ipcRenderer.invoke('web:configure', opts),
    clearPartition: (partition: string): Promise<boolean> => ipcRenderer.invoke('web:clear-partition', partition),
    autofillCreds: (entryId: string): Promise<{ username: string; password: string }> =>
      ipcRenderer.invoke('web:autofill-creds', entryId),
  },
  net: {
    checkEntry: (entryId: string): Promise<CheckResult> => ipcRenderer.invoke('net:check-entry', entryId),
    checkBatch: (entryIds: string[]): Promise<CheckResult[]> => ipcRenderer.invoke('net:check-batch', entryIds),
    pingOnce: (host: string): Promise<{ alive: boolean; latencyMs: number | null; raw: string }> =>
      ipcRenderer.invoke('net:ping-once', host),
    traceroute: (host: string): Promise<string[]> => ipcRenderer.invoke('net:traceroute', host),
    localSubnet: (): Promise<string> => ipcRenderer.invoke('net:local-subnet'),
    scanLan: (prefix?: string): Promise<DiscoveredHost[]> => ipcRenderer.invoke('net:scan-lan', prefix),
  },
  io: {
    exportVault: (
      format: 'json' | 'csv' | 'encrypted',
      includeSecrets: boolean,
      password?: string,
    ): Promise<{ canceled: boolean; filePath?: string }> =>
      ipcRenderer.invoke('io:export', format, includeSecrets, password),
    importVault: (
      format: 'json' | 'csv' | 'rdm' | 'encrypted' | 'finalshell' | 'xshell' | 'mobaxterm',
      password?: string,
    ): Promise<{ canceled: boolean; summary?: ImportSummary }> =>
      ipcRenderer.invoke('io:import', format, password),
  },
  sync: {
    listBackups: (): Promise<{ dir: string; items: BackupFileInfo[] }> => ipcRenderer.invoke('backup:list'),
    createBackup: (): Promise<BackupFileInfo> => ipcRenderer.invoke('backup:create'),
    restoreBackup: (backupPath: string): Promise<VaultStatus> => ipcRenderer.invoke('backup:restore', backupPath),
    openBackupDir: (): Promise<string> => ipcRenderer.invoke('backup:open-dir'),
    testWebDav: (): Promise<{ ok: boolean; status: number; message: string }> => ipcRenderer.invoke('webdav:test'),
    pushWebDav: (): Promise<{ url: string; bytes: number }> => ipcRenderer.invoke('webdav:push'),
    pullWebDav: (): Promise<{ url: string; bytes: number; status: VaultStatus }> => ipcRenderer.invoke('webdav:pull'),
    onAutoSyncStatus: (cb: (payload: { state: 'syncing' | 'ok' | 'error'; at?: number; message?: string }) => void): (() => void) => {
      const listener = (
        _e: Electron.IpcRendererEvent,
        payload: { state: 'syncing' | 'ok' | 'error'; at?: number; message?: string },
      ) => cb(payload);
      ipcRenderer.on('sync:auto-status', listener);
      return () => ipcRenderer.removeListener('sync:auto-status', listener);
    },
  },
  audit: {
    list: (limit?: number): Promise<AuditLogItem[]> => ipcRenderer.invoke('audit:list', limit),
    clear: (): Promise<boolean> => ipcRenderer.invoke('audit:clear'),
  },
  dialog: {
    pickImage: (): Promise<{ canceled: boolean; dataUrl?: string }> => ipcRenderer.invoke('dialog:pick-image'),
  },
};

export type DeskVaultApi = typeof api;

contextBridge.exposeInMainWorld('deskVault', api);
