import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import {
  AppSettingsUpdate,
  AuditLogItem,
  CredentialInput,
  CredentialItem,
  EntryConfig,
  FolderInput,
  FolderItem,
  PortForwardInput,
  PortForwardRule,
  ProtocolType,
  ResolvedCredentialPreview,
  ResolvedCredentialSecrets,
  SessionEntry,
  SessionEntryInput,
  SnippetInput,
  SnippetItem,
  VaultSnapshot,
  VaultStatus,
} from '../../shared/types';
import {
  createVerifier,
  decryptString,
  deriveMasterKey,
  encryptString,
  generateSaltHex,
  verifyMasterKey,
} from './crypto';

export function defaultPortForProtocol(protocol: ProtocolType): number {
  switch (protocol) {
    case 'rdp':
      return 3389;
    case 'ssh':
    case 'sftp':
      return 22;
    case 'vnc':
      return 5900;
    case 'web':
      return 443;
    case 'telnet':
      return 23;
    default:
      return 0;
  }
}

interface RawRow {
  [key: string]: unknown;
}

export class VaultService {
  private sqlJs: SqlJsStatic | null = null;
  private db: Database | null = null;
  private masterKey: Buffer | null = null;
  private readonly dbPath: string;
  private readonly keyProtector?: {
    protect: (rawKeyHex: string) => string;
    unprotect: (stored: string) => string;
  };

  constructor(
    userDataDir: string,
    keyProtector?: { protect: (rawKeyHex: string) => string; unprotect: (stored: string) => string },
  ) {
    if (!fs.existsSync(userDataDir)) {
      fs.mkdirSync(userDataDir, { recursive: true });
    }
    this.dbPath = path.join(userDataDir, 'deskvault.sqlite');
    this.keyProtector = keyProtector;
  }

  async init(): Promise<void> {
    const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
    this.sqlJs = await initSqlJs({
      locateFile: () => wasmPath,
    });

    if (fs.existsSync(this.dbPath)) {
      const fileBuffer = fs.readFileSync(this.dbPath);
      this.db = new this.sqlJs.Database(fileBuffer);
    } else {
      this.db = new this.sqlJs.Database();
    }

    this.ensureSchema();
    this.initOrAutoUnlock();
    this.persist();
  }

  private initOrAutoUnlock(): void {
    const verifier = this.getMeta('verifier');
    const passwordProtected = this.getMeta('password_protected');

    // Fresh database: initialize in passwordless mode automatically (no first-run password prompt)
    if (!verifier) {
      const rawKey = crypto.randomBytes(32);
      const rawHex = rawKey.toString('hex');
      const storedKey = this.keyProtector ? this.keyProtector.protect(rawHex) : `plain:${rawHex}`;
      this.setMeta('auto_key', storedKey);
      this.setMeta('password_protected', '0');
      this.setMeta('verifier', createVerifier(rawKey));
      this.setMeta('auto_lock_minutes', '0');
      this.setMeta('theme', 'dark');
      this.masterKey = rawKey;

      const existingFolders = this.queryAll('SELECT id FROM folders');
      if (existingFolders.length === 0) {
        const now = Date.now();
        this.exec(
          `INSERT INTO folders (id, parent_id, name, sort_order, credential_mode, notes, created_at, updated_at)
           VALUES (?, NULL, ?, ?, 'none', ?, ?, ?)`,
          [crypto.randomUUID(), '默认分组', 0, '可在文件夹上配置统一凭据，供下属主机自动继承', now, now],
        );
      }
      return;
    }

    // Existing passwordless database: auto-unlock silently on startup
    if (passwordProtected === '0') {
      const storedKey = this.getMeta('auto_key');
      if (storedKey) {
        try {
          const rawHex = storedKey.startsWith('plain:')
            ? storedKey.slice(6)
            : this.keyProtector
              ? this.keyProtector.unprotect(storedKey)
              : storedKey;
          const key = Buffer.from(rawHex, 'hex');
          if (key.length === 32 && verifyMasterKey(verifier, key)) {
            this.masterKey = key;
          }
        } catch {
          // fall back to locked state if key cannot be recovered
        }
      }
    }
  }

  private ensureSchema(): void {
    const db = this.requireDb();
    db.run(`
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS folders (
        id TEXT PRIMARY KEY,
        parent_id TEXT,
        name TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        credential_mode TEXT NOT NULL DEFAULT 'inherit',
        credential_id TEXT,
        custom_username TEXT NOT NULL DEFAULT '',
        custom_domain TEXT NOT NULL DEFAULT '',
        custom_password_enc TEXT NOT NULL DEFAULT '',
        custom_private_key_enc TEXT NOT NULL DEFAULT '',
        custom_passphrase_enc TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS credentials (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        username TEXT NOT NULL DEFAULT '',
        domain TEXT NOT NULL DEFAULT '',
        password_enc TEXT NOT NULL DEFAULT '',
        private_key_enc TEXT NOT NULL DEFAULT '',
        passphrase_enc TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS entries (
        id TEXT PRIMARY KEY,
        folder_id TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        name TEXT NOT NULL,
        protocol TEXT NOT NULL,
        host TEXT NOT NULL DEFAULT '',
        port INTEGER NOT NULL DEFAULT 3389,
        url TEXT NOT NULL DEFAULT '',
        credential_mode TEXT NOT NULL DEFAULT 'inherit',
        credential_id TEXT,
        custom_username TEXT NOT NULL DEFAULT '',
        custom_domain TEXT NOT NULL DEFAULT '',
        custom_password_enc TEXT NOT NULL DEFAULT '',
        custom_private_key_enc TEXT NOT NULL DEFAULT '',
        custom_passphrase_enc TEXT NOT NULL DEFAULT '',
        config_json TEXT NOT NULL DEFAULT '{}',
        tags_json TEXT NOT NULL DEFAULT '[]',
        favorite INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        last_connected_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS snippets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT '通用',
        command TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS port_forwards (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        ssh_entry_id TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'local',
        bind_host TEXT NOT NULL DEFAULT '127.0.0.1',
        bind_port INTEGER NOT NULL,
        target_host TEXT NOT NULL DEFAULT '127.0.0.1',
        target_port INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        action TEXT NOT NULL,
        target TEXT NOT NULL,
        detail TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL
      );
    `);

    // Migrate older databases that lack entries.sort_order
    const entryCols = this.queryAll('PRAGMA table_info(entries)').map((r) => String(r.name));
    if (!entryCols.includes('sort_order')) {
      db.run('ALTER TABLE entries ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0');
    }

    // Seed useful starter SSH snippets on first run
    const existingSnippets = this.queryAll('SELECT id FROM snippets LIMIT 1');
    if (existingSnippets.length === 0) {
      const now = Date.now();
      const starters = [
        ['查看磁盘空间', '系统监控', 'df -h', '显示各挂载分区可用空间'],
        ['查看内存与负载', '系统监控', 'free -h && uptime', '显示内存占用与系统平均负载'],
        ['查看监听端口', '网络排查', 'ss -tulpn', '列出所有 TCP/UDP 监听端口及进程'],
        ['查看 Docker 容器', '容器运维', 'docker ps --format "table {{.Names}}\\t{{.Status}}\\t{{.Ports}}"', '简洁查看运行中的容器'],
      ];
      for (const [name, category, command, notes] of starters) {
        this.exec(
          'INSERT INTO snippets (id, name, category, command, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [crypto.randomUUID(), name, category, command, notes, now, now],
        );
      }
    }
  }

  private requireDb(): Database {
    if (!this.db) throw new Error('Database not initialized');
    return this.db;
  }

  private requireKey(): Buffer {
    if (!this.masterKey) throw new Error('Vault is locked');
    return this.masterKey;
  }

  private persist(): void {
    const db = this.requireDb();
    const data = db.export();
    const tempPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tempPath, Buffer.from(data));
    fs.renameSync(tempPath, this.dbPath);
  }

  private queryAll(sql: string, params: unknown[] = []): RawRow[] {
    const db = this.requireDb();
    const stmt = db.prepare(sql);
    stmt.bind(params as never[]);
    const rows: RawRow[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  }

  private queryOne(sql: string, params: unknown[] = []): RawRow | null {
    const rows = this.queryAll(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  private exec(sql: string, params: unknown[] = []): void {
    const db = this.requireDb();
    const stmt = db.prepare(sql);
    stmt.bind(params as never[]);
    stmt.step();
    stmt.free();
  }

  private getMeta(key: string): string | null {
    const row = this.queryOne('SELECT value FROM meta WHERE key = ?', [key]);
    return row ? String(row.value) : null;
  }

  private setMeta(key: string, value: string): void {
    this.exec(
      'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, value],
    );
  }

  getStatus(): VaultStatus {
    const verifier = this.getMeta('verifier');
    const passwordProtected = this.getMeta('password_protected') !== '0' && Boolean(this.getMeta('salt'));
    const autoLock = Number(this.getMeta('auto_lock_minutes') ?? '0');
    const theme = this.getMeta('theme') === 'light' ? 'light' : 'dark';
    const clipboardClear = Number(this.getMeta('clipboard_clear_seconds') ?? '30');
    const termFontSize = Number(this.getMeta('terminal_font_size') ?? '14');
    const termBgOpacity = Number(this.getMeta('terminal_bg_opacity') ?? '0.18');
    const sidebarWidth = Number(this.getMeta('sidebar_width') ?? '280');
    return {
      initialized: Boolean(verifier),
      unlocked: this.masterKey !== null,
      passwordProtected,
      vaultPath: this.dbPath,
      autoLockMinutes: Number.isFinite(autoLock) ? autoLock : 0,
      theme,
      minimizeToTray: this.getMeta('minimize_to_tray') === '1',
      launchAtStartup: this.getMeta('launch_at_startup') === '1',
      clipboardClearSeconds: Number.isFinite(clipboardClear) ? clipboardClear : 30,
      autoBackupEnabled: this.getMeta('auto_backup_enabled') !== '0',
      webdavAutoSync: this.getMeta('webdav_auto_sync') === '1',
      terminalTheme: this.getMeta('terminal_theme') || 'finalshell',
      terminalFontSize: Number.isFinite(termFontSize) ? termFontSize : 14,
      terminalBgImage: this.getMeta('terminal_bg_image') || '',
      terminalBgOpacity: Number.isFinite(termBgOpacity) ? termBgOpacity : 0.18,
      sidebarOpen: this.getMeta('sidebar_open') !== '0',
      sidebarWidth: Number.isFinite(sidebarWidth) ? Math.max(200, Math.min(460, sidebarWidth)) : 280,
      webdav: {
        url: this.getMeta('webdav_url') || '',
        username: this.getMeta('webdav_user') || '',
        hasPassword: Boolean(this.getMeta('webdav_pass_enc')),
        remoteFileName: this.getMeta('webdav_remote_file') || 'deskvault.sqlite',
      },
    };
  }

  setupMasterPassword(password: string): VaultStatus {
    if (!password || password.length < 4) {
      throw new Error('主密码长度至少 4 位');
    }
    if (this.getMeta('verifier')) {
      throw new Error('凭据库已初始化');
    }
    const salt = generateSaltHex();
    const key = deriveMasterKey(password, salt);
    const verifier = createVerifier(key);
    this.setMeta('salt', salt);
    this.setMeta('verifier', verifier);
    this.setMeta('password_protected', '1');
    this.setMeta('auto_lock_minutes', '15');
    this.setMeta('theme', 'dark');
    this.masterKey = key;

    const existingFolders = this.queryAll('SELECT id FROM folders');
    if (existingFolders.length === 0) {
      const now = Date.now();
      this.exec(
        `INSERT INTO folders (id, parent_id, name, sort_order, credential_mode, notes, created_at, updated_at)
         VALUES (?, NULL, ?, ?, 'none', ?, ?, ?)`,
        [crypto.randomUUID(), '默认分组', 0, '可在文件夹上配置统一凭据，供下属主机自动继承', now, now],
      );
    }

    this.persist();
    return this.getStatus();
  }

  private reencryptAllSecrets(oldKey: Buffer, newKey: Buffer): void {
    const reencrypt = (enc: unknown): string => {
      const s = String(enc ?? '');
      if (!s) return '';
      return encryptString(decryptString(s, oldKey), newKey);
    };

    for (const row of this.queryAll('SELECT id, custom_password_enc, custom_private_key_enc, custom_passphrase_enc FROM folders')) {
      this.exec(
        'UPDATE folders SET custom_password_enc = ?, custom_private_key_enc = ?, custom_passphrase_enc = ? WHERE id = ?',
        [
          reencrypt(row.custom_password_enc),
          reencrypt(row.custom_private_key_enc),
          reencrypt(row.custom_passphrase_enc),
          row.id,
        ],
      );
    }

    for (const row of this.queryAll('SELECT id, password_enc, private_key_enc, passphrase_enc FROM credentials')) {
      this.exec(
        'UPDATE credentials SET password_enc = ?, private_key_enc = ?, passphrase_enc = ? WHERE id = ?',
        [reencrypt(row.password_enc), reencrypt(row.private_key_enc), reencrypt(row.passphrase_enc), row.id],
      );
    }

    for (const row of this.queryAll('SELECT id, custom_password_enc, custom_private_key_enc, custom_passphrase_enc FROM entries')) {
      this.exec(
        'UPDATE entries SET custom_password_enc = ?, custom_private_key_enc = ?, custom_passphrase_enc = ? WHERE id = ?',
        [
          reencrypt(row.custom_password_enc),
          reencrypt(row.custom_private_key_enc),
          reencrypt(row.custom_passphrase_enc),
          row.id,
        ],
      );
    }

    const webdavEnc = this.getMeta('webdav_pass_enc');
    if (webdavEnc) {
      this.setMeta('webdav_pass_enc', reencrypt(webdavEnc));
    }
  }

  enableMasterPassword(newPassword: string): VaultStatus {
    const oldKey = this.requireKey();
    if (!newPassword || newPassword.length < 4) {
      throw new Error('主密码长度至少 4 位');
    }
    const newSalt = generateSaltHex();
    const newKey = deriveMasterKey(newPassword, newSalt);
    this.reencryptAllSecrets(oldKey, newKey);
    this.setMeta('salt', newSalt);
    this.setMeta('verifier', createVerifier(newKey));
    this.setMeta('password_protected', '1');
    this.exec("DELETE FROM meta WHERE key = 'auto_key'");
    this.masterKey = newKey;
    this.persist();
    return this.getStatus();
  }

  disableMasterPassword(currentPassword: string): VaultStatus {
    const oldSalt = this.getMeta('salt');
    const oldVerifier = this.getMeta('verifier');
    if (!oldSalt || !oldVerifier) throw new Error('当前未启用主密码保护');
    const oldKey = deriveMasterKey(currentPassword, oldSalt);
    if (!verifyMasterKey(oldVerifier, oldKey)) {
      throw new Error('当前主密码不正确');
    }

    const rawKey = crypto.randomBytes(32);
    const rawHex = rawKey.toString('hex');
    const storedKey = this.keyProtector ? this.keyProtector.protect(rawHex) : `plain:${rawHex}`;
    this.reencryptAllSecrets(oldKey, rawKey);
    this.setMeta('auto_key', storedKey);
    this.setMeta('verifier', createVerifier(rawKey));
    this.setMeta('password_protected', '0');
    this.setMeta('auto_lock_minutes', '0');
    this.exec("DELETE FROM meta WHERE key = 'salt'");
    this.masterKey = rawKey;
    this.persist();
    return this.getStatus();
  }

  unlock(password: string): boolean {
    const salt = this.getMeta('salt');
    const verifier = this.getMeta('verifier');
    if (!salt || !verifier) {
      throw new Error('请先设置主密码');
    }
    const key = deriveMasterKey(password, salt);
    if (!verifyMasterKey(verifier, key)) {
      return false;
    }
    this.masterKey = key;
    return true;
  }

  lock(): void {
    if (this.masterKey) {
      this.masterKey.fill(0);
      this.masterKey = null;
    }
  }

  changeMasterPassword(oldPassword: string, newPassword: string): void {
    if (!newPassword || newPassword.length < 4) {
      throw new Error('新主密码长度至少 4 位');
    }
    const oldSalt = this.getMeta('salt');
    const oldVerifier = this.getMeta('verifier');
    if (!oldSalt || !oldVerifier) throw new Error('凭据库未初始化');

    const oldKey = deriveMasterKey(oldPassword, oldSalt);
    if (!verifyMasterKey(oldVerifier, oldKey)) {
      throw new Error('原主密码错误');
    }

    const newSalt = generateSaltHex();
    const newKey = deriveMasterKey(newPassword, newSalt);
    this.reencryptAllSecrets(oldKey, newKey);

    this.setMeta('salt', newSalt);
    this.setMeta('verifier', createVerifier(newKey));
    this.masterKey = newKey;
    this.persist();
  }

  updateSettings(settings: AppSettingsUpdate): VaultStatus {
    if (typeof settings.autoLockMinutes === 'number' && settings.autoLockMinutes >= 0) {
      this.setMeta('auto_lock_minutes', String(Math.floor(settings.autoLockMinutes)));
    }
    if (settings.theme === 'dark' || settings.theme === 'light') {
      this.setMeta('theme', settings.theme);
    }
    if (typeof settings.minimizeToTray === 'boolean') {
      this.setMeta('minimize_to_tray', settings.minimizeToTray ? '1' : '0');
    }
    if (typeof settings.launchAtStartup === 'boolean') {
      this.setMeta('launch_at_startup', settings.launchAtStartup ? '1' : '0');
    }
    if (typeof settings.clipboardClearSeconds === 'number' && settings.clipboardClearSeconds >= 0) {
      this.setMeta('clipboard_clear_seconds', String(Math.floor(settings.clipboardClearSeconds)));
    }
    if (typeof settings.autoBackupEnabled === 'boolean') {
      this.setMeta('auto_backup_enabled', settings.autoBackupEnabled ? '1' : '0');
    }
    if (typeof settings.webdavAutoSync === 'boolean') {
      this.setMeta('webdav_auto_sync', settings.webdavAutoSync ? '1' : '0');
    }
    if (typeof settings.terminalTheme === 'string' && settings.terminalTheme) {
      this.setMeta('terminal_theme', settings.terminalTheme);
    }
    if (typeof settings.terminalFontSize === 'number' && settings.terminalFontSize >= 10 && settings.terminalFontSize <= 24) {
      this.setMeta('terminal_font_size', String(Math.round(settings.terminalFontSize)));
    }
    if (typeof settings.terminalBgImage === 'string') {
      this.setMeta('terminal_bg_image', settings.terminalBgImage);
    }
    if (typeof settings.terminalBgOpacity === 'number' && settings.terminalBgOpacity >= 0 && settings.terminalBgOpacity <= 0.8) {
      this.setMeta('terminal_bg_opacity', String(settings.terminalBgOpacity));
    }
    if (typeof settings.sidebarOpen === 'boolean') {
      this.setMeta('sidebar_open', settings.sidebarOpen ? '1' : '0');
    }
    if (typeof settings.sidebarWidth === 'number') {
      this.setMeta('sidebar_width', String(Math.max(200, Math.min(460, Math.round(settings.sidebarWidth)))));
    }
    if (typeof settings.webdavUrl === 'string') {
      this.setMeta('webdav_url', settings.webdavUrl.trim());
    }
    if (typeof settings.webdavUsername === 'string') {
      this.setMeta('webdav_user', settings.webdavUsername.trim());
    }
    if (typeof settings.webdavRemoteFileName === 'string' && settings.webdavRemoteFileName.trim()) {
      this.setMeta('webdav_remote_file', settings.webdavRemoteFileName.trim());
    }
    if (typeof settings.webdavPassword === 'string' && settings.webdavPassword !== '') {
      const key = this.requireKey();
      this.setMeta('webdav_pass_enc', encryptString(settings.webdavPassword, key));
    }
    this.persist();
    return this.getStatus();
  }

  getWebDavSecrets(): { url: string; username: string; password: string; remoteFileName: string } {
    const key = this.requireKey();
    const enc = this.getMeta('webdav_pass_enc') || '';
    return {
      url: this.getMeta('webdav_url') || '',
      username: this.getMeta('webdav_user') || '',
      password: enc ? decryptString(enc, key) : '',
      remoteFileName: this.getMeta('webdav_remote_file') || 'deskvault.sqlite',
    };
  }

  exportDatabaseBuffer(): Buffer {
    return Buffer.from(this.requireDb().export());
  }

  async replaceDatabaseBuffer(buf: Buffer): Promise<void> {
    if (!this.sqlJs) throw new Error('SQL.js not initialized');
    const nextDb = new this.sqlJs.Database(buf);
    this.db?.close();
    this.db = nextDb;
    this.masterKey = null;
    this.ensureSchema();
    this.initOrAutoUnlock();
    this.persist();
  }

  getSnapshot(): VaultSnapshot {
    this.requireKey();
    const status = this.getStatus();
    return {
      folders: this.listFolders(),
      credentials: this.listCredentials(),
      entries: this.listEntries(),
      snippets: this.listSnippets(),
      portForwards: this.listPortForwards(),
      settings: {
        autoLockMinutes: status.autoLockMinutes,
        theme: status.theme,
        minimizeToTray: status.minimizeToTray,
        launchAtStartup: status.launchAtStartup,
        clipboardClearSeconds: status.clipboardClearSeconds,
        autoBackupEnabled: status.autoBackupEnabled,
        webdavAutoSync: status.webdavAutoSync,
        terminalTheme: status.terminalTheme,
        terminalFontSize: status.terminalFontSize,
        terminalBgImage: status.terminalBgImage,
        terminalBgOpacity: status.terminalBgOpacity,
        sidebarOpen: status.sidebarOpen,
        sidebarWidth: status.sidebarWidth,
        webdav: status.webdav,
      },
    };
  }

  listSnippets(): SnippetItem[] {
    this.requireKey();
    return this.queryAll('SELECT * FROM snippets ORDER BY category ASC, name ASC').map((row) => ({
      id: String(row.id),
      name: String(row.name),
      category: String(row.category || '通用'),
      command: String(row.command || ''),
      notes: String(row.notes || ''),
      createdAt: Number(row.created_at ?? 0),
      updatedAt: Number(row.updated_at ?? 0),
    }));
  }

  saveSnippet(input: SnippetInput): SnippetItem {
    this.requireKey();
    const now = Date.now();
    const id = input.id || crypto.randomUUID();
    const existing = this.queryOne('SELECT id FROM snippets WHERE id = ?', [id]);
    if (existing) {
      this.exec(
        'UPDATE snippets SET name = ?, category = ?, command = ?, notes = ?, updated_at = ? WHERE id = ?',
        [input.name.trim(), (input.category || '通用').trim(), input.command, input.notes ?? '', now, id],
      );
    } else {
      this.exec(
        'INSERT INTO snippets (id, name, category, command, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, input.name.trim(), (input.category || '通用').trim(), input.command, input.notes ?? '', now, now],
      );
    }
    this.persist();
    const saved = this.listSnippets().find((s) => s.id === id);
    if (!saved) throw new Error('保存命令片段失败');
    return saved;
  }

  deleteSnippet(id: string): void {
    this.requireKey();
    this.exec('DELETE FROM snippets WHERE id = ?', [id]);
    this.persist();
  }

  listPortForwards(): PortForwardRule[] {
    this.requireKey();
    return this.queryAll('SELECT * FROM port_forwards ORDER BY name ASC').map((row) => ({
      id: String(row.id),
      name: String(row.name),
      sshEntryId: String(row.ssh_entry_id),
      type: (row.type as PortForwardRule['type']) || 'local',
      bindHost: String(row.bind_host || '127.0.0.1'),
      bindPort: Number(row.bind_port || 0),
      targetHost: String(row.target_host || '127.0.0.1'),
      targetPort: Number(row.target_port || 0),
      notes: String(row.notes || ''),
      createdAt: Number(row.created_at ?? 0),
      updatedAt: Number(row.updated_at ?? 0),
    }));
  }

  savePortForward(input: PortForwardInput): PortForwardRule {
    this.requireKey();
    const now = Date.now();
    const id = input.id || crypto.randomUUID();
    const existing = this.queryOne('SELECT id FROM port_forwards WHERE id = ?', [id]);
    if (existing) {
      this.exec(
        `UPDATE port_forwards SET
          name = ?, ssh_entry_id = ?, type = ?, bind_host = ?, bind_port = ?,
          target_host = ?, target_port = ?, notes = ?, updated_at = ?
         WHERE id = ?`,
        [
          input.name.trim(),
          input.sshEntryId,
          input.type,
          (input.bindHost || '127.0.0.1').trim(),
          Number(input.bindPort),
          (input.targetHost || '127.0.0.1').trim(),
          Number(input.targetPort || 0),
          input.notes ?? '',
          now,
          id,
        ],
      );
    } else {
      this.exec(
        `INSERT INTO port_forwards (
          id, name, ssh_entry_id, type, bind_host, bind_port, target_host, target_port, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.name.trim(),
          input.sshEntryId,
          input.type,
          (input.bindHost || '127.0.0.1').trim(),
          Number(input.bindPort),
          (input.targetHost || '127.0.0.1').trim(),
          Number(input.targetPort || 0),
          input.notes ?? '',
          now,
          now,
        ],
      );
    }
    this.persist();
    const saved = this.listPortForwards().find((r) => r.id === id);
    if (!saved) throw new Error('保存端口转发规则失败');
    return saved;
  }

  deletePortForward(id: string): void {
    this.requireKey();
    this.exec('DELETE FROM port_forwards WHERE id = ?', [id]);
    this.persist();
  }

  getWindowBounds(): { x?: number; y?: number; width: number; height: number; maximized: boolean } | null {
    const raw = this.getMeta('window_bounds');
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { x?: number; y?: number; width?: number; height?: number; maximized?: boolean };
      if (!parsed.width || !parsed.height) return null;
      return {
        x: typeof parsed.x === 'number' ? parsed.x : undefined,
        y: typeof parsed.y === 'number' ? parsed.y : undefined,
        width: Math.max(1024, parsed.width),
        height: Math.max(680, parsed.height),
        maximized: Boolean(parsed.maximized),
      };
    } catch {
      return null;
    }
  }

  saveWindowBounds(bounds: { x: number; y: number; width: number; height: number; maximized: boolean }): void {
    this.setMeta('window_bounds', JSON.stringify(bounds));
    this.persist();
  }

  addAuditLog(action: string, target: string, detail = ''): void {
    try {
      this.exec('INSERT INTO audit_logs (id, action, target, detail, created_at) VALUES (?, ?, ?, ?, ?)', [
        crypto.randomUUID(),
        action,
        target,
        detail,
        Date.now(),
      ]);
      // Keep latest 500 logs
      this.exec(
        'DELETE FROM audit_logs WHERE id NOT IN (SELECT id FROM audit_logs ORDER BY created_at DESC LIMIT 500)',
      );
      this.persist();
    } catch {
      // non-fatal
    }
  }

  listAuditLogs(limit = 200): AuditLogItem[] {
    return this.queryAll('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?', [limit]).map((row) => ({
      id: String(row.id),
      action: String(row.action),
      target: String(row.target),
      detail: String(row.detail || ''),
      createdAt: Number(row.created_at ?? 0),
    }));
  }

  clearAuditLogs(): void {
    this.exec('DELETE FROM audit_logs');
    this.persist();
  }

  listFolders(): FolderItem[] {
    this.requireKey();
    return this.queryAll('SELECT * FROM folders ORDER BY sort_order ASC, name ASC').map((row) => ({
      id: String(row.id),
      parentId: row.parent_id ? String(row.parent_id) : null,
      name: String(row.name),
      sortOrder: Number(row.sort_order ?? 0),
      credentialMode: (row.credential_mode as FolderItem['credentialMode']) || 'inherit',
      credentialId: row.credential_id ? String(row.credential_id) : null,
      customUsername: String(row.custom_username ?? ''),
      customDomain: String(row.custom_domain ?? ''),
      hasCustomPassword: Boolean(row.custom_password_enc),
      hasCustomPrivateKey: Boolean(row.custom_private_key_enc),
      notes: String(row.notes ?? ''),
      createdAt: Number(row.created_at ?? 0),
      updatedAt: Number(row.updated_at ?? 0),
    }));
  }

  saveFolder(input: FolderInput): FolderItem {
    const key = this.requireKey();
    const now = Date.now();
    const id = input.id || crypto.randomUUID();
    const existing = this.queryOne('SELECT * FROM folders WHERE id = ?', [id]);

    // Guard against cyclic parent assignment
    if (existing && input.parentId) {
      let cur: string | null = input.parentId;
      while (cur) {
        if (cur === id) throw new Error('不能将文件夹移动到其子目录中');
        const parentRow = this.queryOne('SELECT parent_id FROM folders WHERE id = ?', [cur]);
        cur = parentRow && parentRow.parent_id ? String(parentRow.parent_id) : null;
      }
    }

    const keep = Boolean(input.keepExistingSecrets && existing);
    const pwdEnc =
      input.customPassword !== undefined && input.customPassword !== ''
        ? encryptString(input.customPassword, key)
        : keep
          ? String(existing?.custom_password_enc ?? '')
          : '';
    const keyEnc =
      input.customPrivateKey !== undefined && input.customPrivateKey !== ''
        ? encryptString(input.customPrivateKey, key)
        : keep
          ? String(existing?.custom_private_key_enc ?? '')
          : '';
    const passEnc =
      input.customPassphrase !== undefined && input.customPassphrase !== ''
        ? encryptString(input.customPassphrase, key)
        : keep
          ? String(existing?.custom_passphrase_enc ?? '')
          : '';

    if (existing) {
      this.exec(
        `UPDATE folders SET
          parent_id = ?, name = ?, sort_order = ?, credential_mode = ?, credential_id = ?,
          custom_username = ?, custom_domain = ?, custom_password_enc = ?,
          custom_private_key_enc = ?, custom_passphrase_enc = ?, notes = ?, updated_at = ?
         WHERE id = ?`,
        [
          input.parentId,
          input.name.trim(),
          input.sortOrder ?? Number(existing.sort_order ?? 0),
          input.credentialMode,
          input.credentialId,
          input.customUsername ?? '',
          input.customDomain ?? '',
          pwdEnc,
          keyEnc,
          passEnc,
          input.notes ?? '',
          now,
          id,
        ],
      );
    } else {
      this.exec(
        `INSERT INTO folders (
          id, parent_id, name, sort_order, credential_mode, credential_id,
          custom_username, custom_domain, custom_password_enc, custom_private_key_enc,
          custom_passphrase_enc, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.parentId,
          input.name.trim(),
          input.sortOrder ?? 0,
          input.credentialMode,
          input.credentialId,
          input.customUsername ?? '',
          input.customDomain ?? '',
          pwdEnc,
          keyEnc,
          passEnc,
          input.notes ?? '',
          now,
          now,
        ],
      );
    }

    this.persist();
    const item = this.listFolders().find((f) => f.id === id);
    if (!item) throw new Error('Failed to save folder');
    return item;
  }

  deleteFolder(id: string): void {
    this.requireKey();
    const allFolders = this.listFolders();
    const toDelete = new Set<string>([id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const f of allFolders) {
        if (f.parentId && toDelete.has(f.parentId) && !toDelete.has(f.id)) {
          toDelete.add(f.id);
          changed = true;
        }
      }
    }
    for (const fid of toDelete) {
      this.exec('DELETE FROM entries WHERE folder_id = ?', [fid]);
      this.exec('DELETE FROM folders WHERE id = ?', [fid]);
    }
    this.persist();
  }

  listCredentials(): CredentialItem[] {
    this.requireKey();
    return this.queryAll('SELECT * FROM credentials ORDER BY name ASC').map((row) => ({
      id: String(row.id),
      name: String(row.name),
      username: String(row.username ?? ''),
      domain: String(row.domain ?? ''),
      hasPassword: Boolean(row.password_enc),
      hasPrivateKey: Boolean(row.private_key_enc),
      notes: String(row.notes ?? ''),
      createdAt: Number(row.created_at ?? 0),
      updatedAt: Number(row.updated_at ?? 0),
    }));
  }

  getCredentialSecrets(id: string): { password: string; privateKey: string; passphrase: string } {
    const key = this.requireKey();
    const row = this.queryOne('SELECT * FROM credentials WHERE id = ?', [id]);
    if (!row) throw new Error('凭据不存在');
    return {
      password: decryptString(String(row.password_enc ?? ''), key),
      privateKey: decryptString(String(row.private_key_enc ?? ''), key),
      passphrase: decryptString(String(row.passphrase_enc ?? ''), key),
    };
  }

  saveCredential(input: CredentialInput): CredentialItem {
    const key = this.requireKey();
    const now = Date.now();
    const id = input.id || crypto.randomUUID();
    const existing = this.queryOne('SELECT * FROM credentials WHERE id = ?', [id]);
    const keep = Boolean(input.keepExistingSecrets && existing);

    const pwdEnc =
      input.password !== undefined && input.password !== ''
        ? encryptString(input.password, key)
        : keep
          ? String(existing?.password_enc ?? '')
          : '';
    const keyEnc =
      input.privateKey !== undefined && input.privateKey !== ''
        ? encryptString(input.privateKey, key)
        : keep
          ? String(existing?.private_key_enc ?? '')
          : '';
    const passEnc =
      input.passphrase !== undefined && input.passphrase !== ''
        ? encryptString(input.passphrase, key)
        : keep
          ? String(existing?.passphrase_enc ?? '')
          : '';

    if (existing) {
      this.exec(
        `UPDATE credentials SET
          name = ?, username = ?, domain = ?, password_enc = ?,
          private_key_enc = ?, passphrase_enc = ?, notes = ?, updated_at = ?
         WHERE id = ?`,
        [
          input.name.trim(),
          input.username ?? '',
          input.domain ?? '',
          pwdEnc,
          keyEnc,
          passEnc,
          input.notes ?? '',
          now,
          id,
        ],
      );
    } else {
      this.exec(
        `INSERT INTO credentials (
          id, name, username, domain, password_enc, private_key_enc, passphrase_enc, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.name.trim(),
          input.username ?? '',
          input.domain ?? '',
          pwdEnc,
          keyEnc,
          passEnc,
          input.notes ?? '',
          now,
          now,
        ],
      );
    }

    this.persist();
    const item = this.listCredentials().find((c) => c.id === id);
    if (!item) throw new Error('Failed to save credential');
    return item;
  }

  deleteCredential(id: string): void {
    this.requireKey();
    this.exec("UPDATE entries SET credential_id = NULL WHERE credential_id = ?", [id]);
    this.exec("UPDATE folders SET credential_id = NULL WHERE credential_id = ?", [id]);
    this.exec('DELETE FROM credentials WHERE id = ?', [id]);
    this.persist();
  }

  listEntries(): SessionEntry[] {
    this.requireKey();
    return this.queryAll('SELECT * FROM entries ORDER BY sort_order ASC, favorite DESC, name ASC').map((row) =>
      this.mapEntryRow(row),
    );
  }

  getEntry(id: string): SessionEntry | null {
    this.requireKey();
    const row = this.queryOne('SELECT * FROM entries WHERE id = ?', [id]);
    return row ? this.mapEntryRow(row) : null;
  }

  private mapEntryRow(row: RawRow): SessionEntry {
    let config: EntryConfig = {};
    let tags: string[] = [];
    try {
      config = JSON.parse(String(row.config_json || '{}'));
    } catch {
      config = {};
    }
    try {
      const parsed = JSON.parse(String(row.tags_json || '[]'));
      tags = Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      tags = [];
    }

    return {
      id: String(row.id),
      folderId: row.folder_id ? String(row.folder_id) : null,
      sortOrder: Number(row.sort_order ?? 0),
      name: String(row.name),
      protocol: (row.protocol as ProtocolType) || 'rdp',
      host: String(row.host ?? ''),
      port: Number(row.port ?? defaultPortForProtocol((row.protocol as ProtocolType) || 'rdp')),
      url: String(row.url ?? ''),
      credentialMode: (row.credential_mode as SessionEntry['credentialMode']) || 'inherit',
      credentialId: row.credential_id ? String(row.credential_id) : null,
      customUsername: String(row.custom_username ?? ''),
      customDomain: String(row.custom_domain ?? ''),
      hasCustomPassword: Boolean(row.custom_password_enc),
      hasCustomPrivateKey: Boolean(row.custom_private_key_enc),
      config,
      tags,
      favorite: Number(row.favorite ?? 0) === 1,
      notes: String(row.notes ?? ''),
      lastConnectedAt: row.last_connected_at ? Number(row.last_connected_at) : null,
      createdAt: Number(row.created_at ?? 0),
      updatedAt: Number(row.updated_at ?? 0),
    };
  }

  saveEntry(input: SessionEntryInput): SessionEntry {
    const key = this.requireKey();
    const now = Date.now();
    const id = input.id || crypto.randomUUID();
    const existing = this.queryOne('SELECT * FROM entries WHERE id = ?', [id]);
    const keep = Boolean(input.keepExistingSecrets && existing);

    const pwdEnc =
      input.customPassword !== undefined && input.customPassword !== ''
        ? encryptString(input.customPassword, key)
        : keep
          ? String(existing?.custom_password_enc ?? '')
          : '';
    const keyEnc =
      input.customPrivateKey !== undefined && input.customPrivateKey !== ''
        ? encryptString(input.customPrivateKey, key)
        : keep
          ? String(existing?.custom_private_key_enc ?? '')
          : '';
    const passEnc =
      input.customPassphrase !== undefined && input.customPassphrase !== ''
        ? encryptString(input.customPassphrase, key)
        : keep
          ? String(existing?.custom_passphrase_enc ?? '')
          : '';

    const port =
      typeof input.port === 'number' && input.port > 0
        ? input.port
        : defaultPortForProtocol(input.protocol);

    const configJson = JSON.stringify(input.config ?? {});
    const tagsJson = JSON.stringify((input.tags ?? []).map((t) => t.trim()).filter(Boolean));

    if (existing) {
      this.exec(
        `UPDATE entries SET
          folder_id = ?, name = ?, protocol = ?, host = ?, port = ?, url = ?,
          credential_mode = ?, credential_id = ?, custom_username = ?, custom_domain = ?,
          custom_password_enc = ?, custom_private_key_enc = ?, custom_passphrase_enc = ?,
          config_json = ?, tags_json = ?, favorite = ?, notes = ?, updated_at = ?
         WHERE id = ?`,
        [
          input.folderId,
          input.name.trim(),
          input.protocol,
          (input.host ?? '').trim(),
          port,
          (input.url ?? '').trim(),
          input.credentialMode,
          input.credentialId,
          input.customUsername ?? '',
          input.customDomain ?? '',
          pwdEnc,
          keyEnc,
          passEnc,
          configJson,
          tagsJson,
          input.favorite ? 1 : 0,
          input.notes ?? '',
          now,
          id,
        ],
      );
    } else {
      this.exec(
        `INSERT INTO entries (
          id, folder_id, name, protocol, host, port, url,
          credential_mode, credential_id, custom_username, custom_domain,
          custom_password_enc, custom_private_key_enc, custom_passphrase_enc,
          config_json, tags_json, favorite, notes, last_connected_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        [
          id,
          input.folderId,
          input.name.trim(),
          input.protocol,
          (input.host ?? '').trim(),
          port,
          (input.url ?? '').trim(),
          input.credentialMode,
          input.credentialId,
          input.customUsername ?? '',
          input.customDomain ?? '',
          pwdEnc,
          keyEnc,
          passEnc,
          configJson,
          tagsJson,
          input.favorite ? 1 : 0,
          input.notes ?? '',
          now,
          now,
        ],
      );
    }

    this.persist();
    const item = this.getEntry(id);
    if (!item) throw new Error('Failed to save entry');
    return item;
  }

  deleteEntry(id: string): void {
    this.requireKey();
    this.exec('DELETE FROM entries WHERE id = ?', [id]);
    this.persist();
  }

  duplicateEntry(id: string): SessionEntry {
    const key = this.requireKey();
    const row = this.queryOne('SELECT * FROM entries WHERE id = ?', [id]);
    if (!row) throw new Error('会话不存在');
    const newId = crypto.randomUUID();
    const now = Date.now();
    const newName = `${String(row.name)} (副本)`;
    this.exec(
      `INSERT INTO entries (
        id, folder_id, sort_order, name, protocol, host, port, url,
        credential_mode, credential_id, custom_username, custom_domain,
        custom_password_enc, custom_private_key_enc, custom_passphrase_enc,
        config_json, tags_json, favorite, notes, last_connected_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      [
        newId,
        row.folder_id ?? null,
        Number(row.sort_order ?? 0) + 1,
        newName,
        row.protocol,
        row.host ?? '',
        Number(row.port ?? 3389),
        row.url ?? '',
        row.credential_mode ?? 'inherit',
        row.credential_id ?? null,
        row.custom_username ?? '',
        row.custom_domain ?? '',
        row.custom_password_enc ? encryptString(decryptString(String(row.custom_password_enc), key), key) : '',
        row.custom_private_key_enc ? encryptString(decryptString(String(row.custom_private_key_enc), key), key) : '',
        row.custom_passphrase_enc ? encryptString(decryptString(String(row.custom_passphrase_enc), key), key) : '',
        row.config_json ?? '{}',
        row.tags_json ?? '[]',
        0,
        row.notes ?? '',
        now,
        now,
      ],
    );
    this.persist();
    return this.getEntry(newId)!;
  }

  moveEntry(entryId: string, targetFolderId: string | null, sortOrder?: number): SessionEntry {
    this.requireKey();
    const now = Date.now();
    if (typeof sortOrder === 'number') {
      this.exec('UPDATE entries SET folder_id = ?, sort_order = ?, updated_at = ? WHERE id = ?', [
        targetFolderId,
        sortOrder,
        now,
        entryId,
      ]);
    } else {
      this.exec('UPDATE entries SET folder_id = ?, updated_at = ? WHERE id = ?', [targetFolderId, now, entryId]);
    }
    this.persist();
    const updated = this.getEntry(entryId);
    if (!updated) throw new Error('会话不存在');
    return updated;
  }

  moveFolder(folderId: string, targetParentId: string | null, sortOrder?: number): FolderItem {
    this.requireKey();
    if (targetParentId) {
      let cur: string | null = targetParentId;
      while (cur) {
        if (cur === folderId) throw new Error('不能将文件夹移动到自身或子文件夹中');
        const p = this.queryOne('SELECT parent_id FROM folders WHERE id = ?', [cur]);
        cur = p && p.parent_id ? String(p.parent_id) : null;
      }
    }
    const now = Date.now();
    if (typeof sortOrder === 'number') {
      this.exec('UPDATE folders SET parent_id = ?, sort_order = ?, updated_at = ? WHERE id = ?', [
        targetParentId,
        sortOrder,
        now,
        folderId,
      ]);
    } else {
      this.exec('UPDATE folders SET parent_id = ?, updated_at = ? WHERE id = ?', [targetParentId, now, folderId]);
    }
    this.persist();
    const updated = this.listFolders().find((f) => f.id === folderId);
    if (!updated) throw new Error('文件夹不存在');
    return updated;
  }

  markEntryConnected(id: string): void {
    this.requireKey();
    this.exec('UPDATE entries SET last_connected_at = ? WHERE id = ?', [Date.now(), id]);
    this.persist();
  }

  toggleFavorite(id: string): SessionEntry {
    const entry = this.getEntry(id);
    if (!entry) throw new Error('会话不存在');
    this.exec('UPDATE entries SET favorite = ? WHERE id = ?', [entry.favorite ? 0 : 1, id]);
    this.persist();
    return this.getEntry(id)!;
  }

  resolveEntryCredentials(entryId: string): ResolvedCredentialSecrets {
    const key = this.requireKey();
    const row = this.queryOne('SELECT * FROM entries WHERE id = ?', [entryId]);
    if (!row) {
      return {
        username: '',
        domain: '',
        password: '',
        privateKey: '',
        passphrase: '',
        hasPassword: false,
        hasPrivateKey: false,
        sourceLabel: '无凭据',
      };
    }

    const mode = String(row.credential_mode ?? 'inherit');
    if (mode === 'none') {
      return this.emptyResolved('未配置凭据');
    }

    if (mode === 'custom') {
      const password = decryptString(String(row.custom_password_enc ?? ''), key);
      const privateKey = decryptString(String(row.custom_private_key_enc ?? ''), key);
      const passphrase = decryptString(String(row.custom_passphrase_enc ?? ''), key);
      return {
        username: String(row.custom_username ?? ''),
        domain: String(row.custom_domain ?? ''),
        password,
        privateKey,
        passphrase,
        hasPassword: Boolean(password),
        hasPrivateKey: Boolean(privateKey),
        sourceLabel: '会话自定义凭据',
      };
    }

    if (mode === 'credential' && row.credential_id) {
      return this.resolveByCredentialId(String(row.credential_id), '凭据库');
    }

    // Inherit: walk up folder hierarchy
    let curFolderId = row.folder_id ? String(row.folder_id) : null;
    const visited = new Set<string>();
    while (curFolderId && !visited.has(curFolderId)) {
      visited.add(curFolderId);
      const f = this.queryOne('SELECT * FROM folders WHERE id = ?', [curFolderId]);
      if (!f) break;
      const fMode = String(f.credential_mode ?? 'inherit');
      const fName = String(f.name ?? '');
      if (fMode === 'custom') {
        const password = decryptString(String(f.custom_password_enc ?? ''), key);
        const privateKey = decryptString(String(f.custom_private_key_enc ?? ''), key);
        const passphrase = decryptString(String(f.custom_passphrase_enc ?? ''), key);
        return {
          username: String(f.custom_username ?? ''),
          domain: String(f.custom_domain ?? ''),
          password,
          privateKey,
          passphrase,
          hasPassword: Boolean(password),
          hasPrivateKey: Boolean(privateKey),
          sourceLabel: `继承自文件夹「${fName}」`,
        };
      }
      if (fMode === 'credential' && f.credential_id) {
        return this.resolveByCredentialId(
          String(f.credential_id),
          `继承自文件夹「${fName}」→ 凭据库`,
        );
      }
      if (fMode === 'none') {
        return this.emptyResolved(`文件夹「${fName}」禁用继承`);
      }
      curFolderId = f.parent_id ? String(f.parent_id) : null;
    }

    return this.emptyResolved('未继承到凭据');
  }

  resolveEntryCredentialPreview(entryId: string): ResolvedCredentialPreview {
    const full = this.resolveEntryCredentials(entryId);
    return {
      username: full.username,
      domain: full.domain,
      hasPassword: full.hasPassword,
      hasPrivateKey: full.hasPrivateKey,
      sourceLabel: full.sourceLabel,
    };
  }

  private resolveByCredentialId(credId: string, prefix: string): ResolvedCredentialSecrets {
    const key = this.requireKey();
    const cred = this.queryOne('SELECT * FROM credentials WHERE id = ?', [credId]);
    if (!cred) return this.emptyResolved('引用的凭据已删除');
    const password = decryptString(String(cred.password_enc ?? ''), key);
    const privateKey = decryptString(String(cred.private_key_enc ?? ''), key);
    const passphrase = decryptString(String(cred.passphrase_enc ?? ''), key);
    return {
      username: String(cred.username ?? ''),
      domain: String(cred.domain ?? ''),
      password,
      privateKey,
      passphrase,
      hasPassword: Boolean(password),
      hasPrivateKey: Boolean(privateKey),
      sourceLabel: `${prefix}「${String(cred.name)}」`,
    };
  }

  private emptyResolved(sourceLabel: string): ResolvedCredentialSecrets {
    return {
      username: '',
      domain: '',
      password: '',
      privateKey: '',
      passphrase: '',
      hasPassword: false,
      hasPrivateKey: false,
      sourceLabel,
    };
  }

  getEntryCustomSecrets(entryId: string): { password: string; privateKey: string; passphrase: string } {
    const key = this.requireKey();
    const row = this.queryOne('SELECT * FROM entries WHERE id = ?', [entryId]);
    if (!row) throw new Error('会话不存在');
    return {
      password: decryptString(String(row.custom_password_enc ?? ''), key),
      privateKey: decryptString(String(row.custom_private_key_enc ?? ''), key),
      passphrase: decryptString(String(row.custom_passphrase_enc ?? ''), key),
    };
  }

  getFolderCustomSecrets(folderId: string): { password: string; privateKey: string; passphrase: string } {
    const key = this.requireKey();
    const row = this.queryOne('SELECT * FROM folders WHERE id = ?', [folderId]);
    if (!row) throw new Error('文件夹不存在');
    return {
      password: decryptString(String(row.custom_password_enc ?? ''), key),
      privateKey: decryptString(String(row.custom_private_key_enc ?? ''), key),
      passphrase: decryptString(String(row.custom_passphrase_enc ?? ''), key),
    };
  }

  /**
   * Helper for export/import: find or create nested folder path like "Prod/US-East"
   */
  ensureFolderPath(folderPath: string): string | null {
    const parts = folderPath
      .split(/[\\/]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return null;

    let parentId: string | null = null;
    for (const part of parts) {
      const existing: RawRow | null = parentId
        ? this.queryOne('SELECT id FROM folders WHERE parent_id = ? AND name = ?', [parentId, part])
        : this.queryOne('SELECT id FROM folders WHERE parent_id IS NULL AND name = ?', [part]);
      if (existing) {
        parentId = String(existing.id);
      } else {
        const created = this.saveFolder({
          parentId,
          name: part,
          credentialMode: 'inherit',
          credentialId: null,
        });
        parentId = created.id;
      }
    }
    return parentId;
  }

  getFolderPathMap(): Map<string, string> {
    const folders = this.listFolders();
    const byId = new Map(folders.map((f) => [f.id, f]));
    const result = new Map<string, string>();
    for (const f of folders) {
      const parts: string[] = [];
      let cur: FolderItem | undefined = f;
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        parts.unshift(cur.name);
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
      result.set(f.id, parts.join('/'));
    }
    return result;
  }
}
