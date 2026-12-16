import fs from 'fs';
import path from 'path';
import { BackupFileInfo } from '../../shared/types';
import { VaultService } from './vault';

export class SyncBackupService {
  private readonly backupDir: string;

  constructor(
    private readonly userDataDir: string,
    private readonly vault: VaultService,
  ) {
    this.backupDir = path.join(userDataDir, 'backups');
    if (!fs.existsSync(this.backupDir)) {
      fs.mkdirSync(this.backupDir, { recursive: true });
    }
  }

  getBackupDir(): string {
    return this.backupDir;
  }

  createLocalBackup(tag = 'manual'): BackupFileInfo {
    const srcPath = this.vault.getStatus().vaultPath;
    if (!fs.existsSync(srcPath)) {
      throw new Error('数据库文件不存在');
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const name = `deskvault-${tag}-${stamp}.sqlite`;
    const dest = path.join(this.backupDir, name);
    fs.copyFileSync(srcPath, dest);
    this.pruneOldBackups(20);
    const stat = fs.statSync(dest);
    return { name, path: dest, size: stat.size, modifiedAt: stat.mtimeMs };
  }

  listBackups(): BackupFileInfo[] {
    if (!fs.existsSync(this.backupDir)) return [];
    return fs
      .readdirSync(this.backupDir)
      .filter((f) => f.endsWith('.sqlite'))
      .map((name) => {
        const full = path.join(this.backupDir, name);
        const st = fs.statSync(full);
        return { name, path: full, size: st.size, modifiedAt: st.mtimeMs };
      })
      .sort((a, b) => b.modifiedAt - a.modifiedAt);
  }

  private pruneOldBackups(maxKeep: number): void {
    const list = this.listBackups();
    for (const old of list.slice(maxKeep)) {
      try {
        fs.unlinkSync(old.path);
      } catch {
        // ignore
      }
    }
  }

  async restoreLocalBackup(backupPath: string): Promise<void> {
    if (!fs.existsSync(backupPath)) throw new Error('备份文件不存在');
    this.createLocalBackup('pre-restore');
    const data = fs.readFileSync(backupPath);
    await this.vault.replaceDatabaseBuffer(data);
  }

  private buildWebDavTargetUrl(baseUrl: string, fileName: string): string {
    const trimmed = baseUrl.trim().replace(/\/+$/, '');
    const cleanFile = (fileName || 'deskvault.sqlite').replace(/^\/+/, '');
    if (trimmed.toLowerCase().endsWith('.sqlite')) {
      return trimmed;
    }
    return `${trimmed}/${cleanFile}`;
  }

  private buildAuthHeaders(username: string, password: string): Record<string, string> {
    const headers: Record<string, string> = {};
    if (username || password) {
      headers.Authorization = `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;
    }
    return headers;
  }

  async testWebDav(): Promise<{ ok: boolean; status: number; message: string }> {
    const cfg = this.vault.getWebDavSecrets();
    if (!cfg.url) throw new Error('请先填写 WebDAV 地址');
    const url = cfg.url.trim();
    const res = await fetch(url, {
      method: 'OPTIONS',
      headers: this.buildAuthHeaders(cfg.username, cfg.password),
    });
    if (res.ok || res.status === 200 || res.status === 204 || res.status === 207) {
      return { ok: true, status: res.status, message: `连接成功 (HTTP ${res.status})` };
    }
    return { ok: false, status: res.status, message: `WebDAV 返回 HTTP ${res.status} ${res.statusText}` };
  }

  async pushWebDav(): Promise<{ url: string; bytes: number }> {
    const cfg = this.vault.getWebDavSecrets();
    if (!cfg.url) throw new Error('请先配置 WebDAV 地址');
    const targetUrl = this.buildWebDavTargetUrl(cfg.url, cfg.remoteFileName);
    const buf = this.vault.exportDatabaseBuffer();
    const res = await fetch(targetUrl, {
      method: 'PUT',
      headers: {
        ...this.buildAuthHeaders(cfg.username, cfg.password),
        'Content-Type': 'application/octet-stream',
      },
      body: new Uint8Array(buf),
    });
    if (!res.ok) {
      throw new Error(`上传失败：HTTP ${res.status} ${res.statusText}`);
    }
    return { url: targetUrl, bytes: buf.length };
  }

  async pullWebDav(): Promise<{ url: string; bytes: number }> {
    const cfg = this.vault.getWebDavSecrets();
    if (!cfg.url) throw new Error('请先配置 WebDAV 地址');
    const targetUrl = this.buildWebDavTargetUrl(cfg.url, cfg.remoteFileName);
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: this.buildAuthHeaders(cfg.username, cfg.password),
    });
    if (!res.ok) {
      throw new Error(`下载失败：HTTP ${res.status} ${res.statusText}`);
    }
    const arr = await res.arrayBuffer();
    const buf = Buffer.from(arr);
    if (buf.length < 16 || buf.subarray(0, 15).toString('ascii') !== 'SQLite format 3') {
      throw new Error('远端文件不是有效的 SQLite 数据库文件');
    }
    this.createLocalBackup('pre-webdav-pull');
    await this.vault.replaceDatabaseBuffer(buf);
    return { url: targetUrl, bytes: buf.length };
  }
}
