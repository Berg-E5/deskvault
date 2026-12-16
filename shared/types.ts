export type ProtocolType = 'rdp' | 'ssh' | 'sftp' | 'vnc' | 'web' | 'telnet';

export type LocalShellType = 'powershell' | 'cmd' | 'wsl' | 'gitbash';

export type CredentialMode = 'none' | 'inherit' | 'credential' | 'custom';

export type SplitLayout = '1x1' | '1x2' | '2x1' | '2x2';

export type EnvColor = 'none' | 'red' | 'amber' | 'emerald' | 'sky' | 'violet';

export interface EntryConfig {
  // Visual & Safety
  color?: EnvColor;
  safeGuard?: boolean;
  autoReconnect?: boolean;

  // RDP options
  colorDepth?: 16 | 24 | 32;
  smartSizing?: boolean;
  dynamicResize?: boolean;
  redirectClipboard?: boolean;
  redirectDrives?: boolean;
  redirectAudio?: boolean;
  enableNla?: boolean;
  authLevel?: 0 | 1 | 2;
  gatewayEnabled?: boolean;
  gatewayHost?: string;
  gatewayUsername?: string;
  gatewayDomain?: string;
  gatewayPassword?: string;

  // Wake-on-LAN (any host-based protocol)
  wolEnabled?: boolean;
  wolMac?: string;
  wolBroadcast?: string;

  // SSH Tunneling (for RDP / VNC / Web / SSH jump host)
  jumpEntryId?: string | null;
  sshTunnelEntryId?: string | null;

  // SSH / SFTP options
  fontSize?: number;
  keepAliveInterval?: number;
  startupCommand?: string;
  sftpDefaultPath?: string;

  // VNC options
  scaleViewport?: boolean;
  viewOnly?: boolean;

  // Web options
  isolatedSession?: boolean;
  proxyRules?: string;
  userAgent?: string;
  autoFillEnabled?: boolean;
  usernameSelector?: string;
  passwordSelector?: string;
  submitSelector?: string;
  ignoreCertErrors?: boolean;
}

export interface FolderItem {
  id: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
  credentialMode: CredentialMode;
  credentialId: string | null;
  customUsername: string;
  customDomain: string;
  hasCustomPassword: boolean;
  hasCustomPrivateKey: boolean;
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export interface FolderInput {
  id?: string;
  parentId: string | null;
  name: string;
  sortOrder?: number;
  credentialMode: CredentialMode;
  credentialId: string | null;
  customUsername?: string;
  customDomain?: string;
  customPassword?: string;
  customPrivateKey?: string;
  customPassphrase?: string;
  keepExistingSecrets?: boolean;
  notes?: string;
}

export interface CredentialItem {
  id: string;
  name: string;
  username: string;
  domain: string;
  hasPassword: boolean;
  hasPrivateKey: boolean;
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export interface CredentialInput {
  id?: string;
  name: string;
  username: string;
  domain?: string;
  password?: string;
  privateKey?: string;
  passphrase?: string;
  keepExistingSecrets?: boolean;
  notes?: string;
}

export interface SessionEntry {
  id: string;
  folderId: string | null;
  sortOrder: number;
  name: string;
  protocol: ProtocolType;
  host: string;
  port: number;
  url: string;
  credentialMode: CredentialMode;
  credentialId: string | null;
  customUsername: string;
  customDomain: string;
  hasCustomPassword: boolean;
  hasCustomPrivateKey: boolean;
  config: EntryConfig;
  tags: string[];
  favorite: boolean;
  notes: string;
  lastConnectedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface SessionEntryInput {
  id?: string;
  folderId: string | null;
  sortOrder?: number;
  name: string;
  protocol: ProtocolType;
  host: string;
  port: number;
  url?: string;
  credentialMode: CredentialMode;
  credentialId: string | null;
  customUsername?: string;
  customDomain?: string;
  customPassword?: string;
  customPrivateKey?: string;
  customPassphrase?: string;
  keepExistingSecrets?: boolean;
  config?: EntryConfig;
  tags?: string[];
  favorite?: boolean;
  notes?: string;
}

export interface SnippetItem {
  id: string;
  name: string;
  category: string;
  command: string;
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export interface SnippetInput {
  id?: string;
  name: string;
  category?: string;
  command: string;
  notes?: string;
}

export interface WebDavSettings {
  url: string;
  username: string;
  hasPassword: boolean;
  remoteFileName: string;
}

export interface AppSettings {
  autoLockMinutes: number;
  theme: 'dark' | 'light';
  minimizeToTray: boolean;
  launchAtStartup: boolean;
  clipboardClearSeconds: number;
  autoBackupEnabled: boolean;
  webdavAutoSync: boolean;
  terminalTheme: string;
  terminalFontSize: number;
  terminalBgImage: string;
  terminalBgOpacity: number;
  sidebarOpen: boolean;
  sidebarWidth: number;
  webdav: WebDavSettings;
}

export interface AppSettingsUpdate {
  autoLockMinutes?: number;
  theme?: 'dark' | 'light';
  minimizeToTray?: boolean;
  launchAtStartup?: boolean;
  clipboardClearSeconds?: number;
  autoBackupEnabled?: boolean;
  webdavAutoSync?: boolean;
  terminalTheme?: string;
  terminalFontSize?: number;
  terminalBgImage?: string;
  terminalBgOpacity?: number;
  sidebarOpen?: boolean;
  sidebarWidth?: number;
  webdavUrl?: string;
  webdavUsername?: string;
  webdavPassword?: string;
  webdavRemoteFileName?: string;
}

export interface AuditLogItem {
  id: string;
  action: string;
  target: string;
  detail: string;
  createdAt: number;
}

export interface DockerContainerItem {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  ports: string;
}

export interface BackupFileInfo {
  name: string;
  path: string;
  size: number;
  modifiedAt: number;
}

export interface ResolvedCredentialPreview {
  username: string;
  domain: string;
  hasPassword: boolean;
  hasPrivateKey: boolean;
  sourceLabel: string;
}

export interface ResolvedCredentialSecrets extends ResolvedCredentialPreview {
  password: string;
  privateKey: string;
  passphrase: string;
}

export interface VaultStatus {
  initialized: boolean;
  unlocked: boolean;
  passwordProtected: boolean;
  vaultPath: string;
  autoLockMinutes: number;
  theme: 'dark' | 'light';
  minimizeToTray: boolean;
  launchAtStartup: boolean;
  clipboardClearSeconds: number;
  autoBackupEnabled: boolean;
  webdavAutoSync: boolean;
  terminalTheme: string;
  terminalFontSize: number;
  terminalBgImage: string;
  terminalBgOpacity: number;
  sidebarOpen: boolean;
  sidebarWidth: number;
  webdav: WebDavSettings;
}

export interface VaultSnapshot {
  folders: FolderItem[];
  credentials: CredentialItem[];
  entries: SessionEntry[];
  snippets: SnippetItem[];
  portForwards: PortForwardRule[];
  settings: AppSettings;
}

export interface CheckResult {
  entryId: string;
  host: string;
  port: number;
  tcpOpen: boolean;
  tcpLatencyMs: number | null;
  pingAlive: boolean;
  pingLatencyMs: number | null;
  error?: string;
  checkedAt: number;
}

export interface SftpFileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifyTime: number;
  permissions: string;
}

export interface LocalFileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifyTime: number;
}

export interface ImportSummary {
  foldersCreated: number;
  entriesCreated: number;
  credentialsCreated: number;
  warnings: string[];
}

export interface RdpBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
  resizeRemote?: boolean;
}

export interface RdpEventPayload {
  tabId: string;
  event: string;
  reason?: string;
  code?: number;
  message?: string;
  width?: number;
  height?: number;
}

export interface SshDataPayload {
  tabId: string;
  data: string;
}

export interface SshStatusPayload {
  tabId: string;
  status: 'connecting' | 'connected' | 'disconnected' | 'error';
  message?: string;
}

export interface QuickConnectRequest {
  protocol: ProtocolType;
  host: string;
  port: number;
  url?: string;
  username?: string;
  password?: string;
  domain?: string;
}

export interface ServerDiskMetric {
  mount: string;
  filesystem: string;
  sizeKB: number;
  usedKB: number;
  availKB: number;
  usePercent: number;
}

export interface ServerProcessItem {
  pid: number;
  user: string;
  cpu: number;
  mem: number;
  command: string;
}

export interface ServerPortItem {
  proto: string;
  localAddress: string;
  process: string;
}

export interface ServerMonitorSnapshot {
  timestamp: number;
  hostname: string;
  os: string;
  uptimeText: string;
  loadAvg: [number, number, number];
  cpuCores: number;
  cpuPercent: number;
  memTotalMB: number;
  memUsedMB: number;
  memPercent: number;
  swapTotalMB: number;
  swapUsedMB: number;
  netRxBytesPerSec: number;
  netTxBytesPerSec: number;
  disks: ServerDiskMetric[];
  processes: ServerProcessItem[];
  ports: ServerPortItem[];
}

export type PortForwardType = 'local' | 'remote' | 'dynamic';

export interface PortForwardRule {
  id: string;
  name: string;
  sshEntryId: string;
  type: PortForwardType;
  bindHost: string;
  bindPort: number;
  targetHost: string;
  targetPort: number;
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export interface PortForwardInput {
  id?: string;
  name: string;
  sshEntryId: string;
  type: PortForwardType;
  bindHost?: string;
  bindPort: number;
  targetHost?: string;
  targetPort?: number;
  notes?: string;
}

export interface PortForwardRuntimeStatus {
  ruleId: string;
  state: 'stopped' | 'starting' | 'running' | 'error';
  activeConnections: number;
  error?: string;
}

export interface BatchExecResult {
  entryId: string;
  entryName: string;
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  error?: string;
}

export interface DiscoveredHost {
  ip: string;
  openPorts: { port: number; protocol: ProtocolType }[];
  latencyMs: number;
}

export interface TransferProgressPayload {
  tabId: string;
  transferId: string;
  direction: 'upload' | 'download';
  fileName: string;
  completedFiles: number;
  totalFiles: number;
  bytesTransferred: number;
  totalBytes: number;
  speedBytesPerSec: number;
  done: boolean;
  error?: string;
}


