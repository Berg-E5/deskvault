import { ImportSummary, ProtocolType } from '../../shared/types';
import { decryptString, deriveMasterKey, encryptString, generateSaltHex } from './crypto';
import { defaultPortForProtocol, VaultService } from './vault';

interface ExportedJsonPayload {
  format: 'deskvault-json-v1';
  exportedAt: string;
  includeSecrets: boolean;
  folders: Array<{
    path: string;
    credentialMode: string;
    customUsername?: string;
    customDomain?: string;
    customPassword?: string;
    notes?: string;
  }>;
  credentials: Array<{
    name: string;
    username: string;
    domain: string;
    password?: string;
    privateKey?: string;
    passphrase?: string;
    notes: string;
  }>;
  entries: Array<{
    name: string;
    folderPath: string;
    protocol: ProtocolType;
    host: string;
    port: number;
    url: string;
    credentialMode: string;
    credentialName?: string;
    customUsername?: string;
    customDomain?: string;
    customPassword?: string;
    customPrivateKey?: string;
    customPassphrase?: string;
    config: Record<string, unknown>;
    tags: string[];
    favorite: boolean;
    notes: string;
  }>;
}

export function exportVaultToJson(vault: VaultService, includeSecrets: boolean): string {
  const folderPathMap = vault.getFolderPathMap();
  const credentials = vault.listCredentials();
  const credNameById = new Map(credentials.map((c) => [c.id, c.name]));

  const payload: ExportedJsonPayload = {
    format: 'deskvault-json-v1',
    exportedAt: new Date().toISOString(),
    includeSecrets,
    folders: vault.listFolders().map((f) => {
      const secrets = includeSecrets ? vault.getFolderCustomSecrets(f.id) : null;
      return {
        path: folderPathMap.get(f.id) || f.name,
        credentialMode: f.credentialMode,
        customUsername: f.customUsername,
        customDomain: f.customDomain,
        customPassword: secrets?.password || undefined,
        notes: f.notes,
      };
    }),
    credentials: credentials.map((c) => {
      const secrets = includeSecrets ? vault.getCredentialSecrets(c.id) : null;
      return {
        name: c.name,
        username: c.username,
        domain: c.domain,
        password: secrets?.password || undefined,
        privateKey: secrets?.privateKey || undefined,
        passphrase: secrets?.passphrase || undefined,
        notes: c.notes,
      };
    }),
    entries: vault.listEntries().map((e) => {
      const secrets = includeSecrets ? vault.getEntryCustomSecrets(e.id) : null;
      return {
        name: e.name,
        folderPath: e.folderId ? folderPathMap.get(e.folderId) || '' : '',
        protocol: e.protocol,
        host: e.host,
        port: e.port,
        url: e.url,
        credentialMode: e.credentialMode,
        credentialName: e.credentialId ? credNameById.get(e.credentialId) : undefined,
        customUsername: e.customUsername,
        customDomain: e.customDomain,
        customPassword: secrets?.password || undefined,
        customPrivateKey: secrets?.privateKey || undefined,
        customPassphrase: secrets?.passphrase || undefined,
        config: e.config as Record<string, unknown>,
        tags: e.tags,
        favorite: e.favorite,
        notes: e.notes,
      };
    }),
  };

  return JSON.stringify(payload, null, 2);
}

export function importVaultFromJson(vault: VaultService, rawJson: string): ImportSummary {
  const data = JSON.parse(rawJson) as Partial<ExportedJsonPayload>;
  const summary: ImportSummary = { foldersCreated: 0, entriesCreated: 0, credentialsCreated: 0, warnings: [] };

  const credMap = new Map(vault.listCredentials().map((c) => [c.name, c.id]));

  for (const c of data.credentials || []) {
    if (!c.name) continue;
    const saved = vault.saveCredential({
      name: c.name,
      username: c.username || '',
      domain: c.domain || '',
      password: c.password || '',
      privateKey: c.privateKey || '',
      passphrase: c.passphrase || '',
      notes: c.notes || '',
    });
    credMap.set(saved.name, saved.id);
    summary.credentialsCreated++;
  }

  for (const f of data.folders || []) {
    if (!f.path) continue;
    const fid = vault.ensureFolderPath(f.path);
    if (fid && f.credentialMode === 'custom') {
      const existing = vault.listFolders().find((x) => x.id === fid);
      if (existing) {
        vault.saveFolder({
          id: existing.id,
          parentId: existing.parentId,
          name: existing.name,
          credentialMode: 'custom',
          credentialId: null,
          customUsername: f.customUsername || '',
          customDomain: f.customDomain || '',
          customPassword: f.customPassword || '',
          notes: f.notes || '',
        });
      }
    }
    summary.foldersCreated++;
  }

  for (const e of data.entries || []) {
    if (!e.name) continue;
    const folderId = e.folderPath ? vault.ensureFolderPath(e.folderPath) : null;
    const protocol = normalizeProtocol(e.protocol);
    const credId = e.credentialName ? credMap.get(e.credentialName) || null : null;
    vault.saveEntry({
      folderId,
      name: e.name,
      protocol,
      host: e.host || '',
      port: Number(e.port) || defaultPortForProtocol(protocol),
      url: e.url || '',
      credentialMode:
        e.credentialMode === 'custom' || e.credentialMode === 'credential' || e.credentialMode === 'none'
          ? e.credentialMode
          : 'inherit',
      credentialId: credId,
      customUsername: e.customUsername || '',
      customDomain: e.customDomain || '',
      customPassword: e.customPassword || '',
      customPrivateKey: e.customPrivateKey || '',
      customPassphrase: e.customPassphrase || '',
      config: e.config || {},
      tags: Array.isArray(e.tags) ? e.tags : [],
      favorite: Boolean(e.favorite),
      notes: e.notes || '',
    });
    summary.entriesCreated++;
  }

  return summary;
}

function csvEscape(v: unknown): string {
  const s = String(v ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

export function exportVaultToCsv(vault: VaultService, includeSecrets: boolean): string {
  const folderPathMap = vault.getFolderPathMap();
  const headers = ['name', 'protocol', 'folder', 'host', 'port', 'url', 'username', 'domain', 'password', 'tags', 'notes'];
  const lines = [headers.join(',')];

  for (const e of vault.listEntries()) {
    const resolved = vault.resolveEntryCredentials(e.id);
    const cols = [
      e.name,
      e.protocol,
      e.folderId ? folderPathMap.get(e.folderId) || '' : '',
      e.host,
      e.port,
      e.url,
      resolved.username,
      resolved.domain,
      includeSecrets ? resolved.password : '',
      e.tags.join(';'),
      e.notes,
    ];
    lines.push(cols.map(csvEscape).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export function importVaultFromCsv(vault: VaultService, rawCsv: string): ImportSummary {
  const rows = parseCsvRows(rawCsv);
  const summary: ImportSummary = { foldersCreated: 0, entriesCreated: 0, credentialsCreated: 0, warnings: [] };
  if (rows.length < 2) {
    summary.warnings.push('CSV 文件为空或缺少数据行');
    return summary;
  }

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idx = (names: string[]) => {
    for (const n of names) {
      const found = header.indexOf(n);
      if (found >= 0) return found;
    }
    return -1;
  };

  const cName = idx(['name', '名称', 'title']);
  const cProto = idx(['protocol', 'type', 'connectiontype', '协议']);
  const cFolder = idx(['folder', 'group', '文件夹', '分组']);
  const cHost = idx(['host', 'hostname', 'ip', 'address', '主机']);
  const cPort = idx(['port', '端口']);
  const cUrl = idx(['url', 'weburl', '网址']);
  const cUser = idx(['username', 'user', '用户名']);
  const cDomain = idx(['domain', '域']);
  const cPass = idx(['password', 'pass', '密码']);
  const cTags = idx(['tags', '标签']);
  const cNotes = idx(['notes', 'description', '备注']);

  const seenFolders = new Set<string>();

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const get = (ci: number) => (ci >= 0 && ci < r.length ? r[ci].trim() : '');
    const name = get(cName) || get(cHost) || get(cUrl);
    if (!name) continue;

    const protocol = normalizeProtocol(get(cProto) || (get(cUrl) ? 'web' : 'rdp'));
    const folderPath = get(cFolder);
    let folderId: string | null = null;
    if (folderPath) {
      folderId = vault.ensureFolderPath(folderPath);
      if (!seenFolders.has(folderPath)) {
        seenFolders.add(folderPath);
        summary.foldersCreated++;
      }
    }

    const username = get(cUser);
    const domain = get(cDomain);
    const password = get(cPass);
    const hasCustomCred = Boolean(username || domain || password);

    vault.saveEntry({
      folderId,
      name,
      protocol,
      host: get(cHost),
      port: Number(get(cPort)) || defaultPortForProtocol(protocol),
      url: get(cUrl),
      credentialMode: hasCustomCred ? 'custom' : 'inherit',
      credentialId: null,
      customUsername: username,
      customDomain: domain,
      customPassword: password,
      tags: get(cTags)
        .split(/[;,]/)
        .map((s) => s.trim())
        .filter(Boolean),
      notes: get(cNotes),
    });
    summary.entriesCreated++;
  }

  return summary;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractXmlTag(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1].trim()) : '';
}

function normalizeProtocol(raw: string): ProtocolType {
  const v = String(raw || '').toLowerCase();
  if (v.includes('sftp') || v.includes('ftp')) return 'sftp';
  if (v.includes('telnet')) return 'telnet';
  if (v.includes('ssh') || v.includes('putty') || v.includes('terminal')) return 'ssh';
  if (v.includes('vnc')) return 'vnc';
  if (v.includes('web') || v.includes('http') || v.includes('browser')) return 'web';
  return 'rdp';
}

/**
 * Parses Devolutions Remote Desktop Manager (.rdm) XML exports.
 */
export function importVaultFromRdmXml(vault: VaultService, xmlContent: string): ImportSummary {
  const summary: ImportSummary = { foldersCreated: 0, entriesCreated: 0, credentialsCreated: 0, warnings: [] };
  const connectionBlocks = xmlContent.match(/<Connection\b[^>]*>[\s\S]*?<\/Connection>/gi) || [];

  if (connectionBlocks.length === 0) {
    summary.warnings.push('未在 .rdm 文件中找到 <Connection> 节点，请确认是标准 Devolutions RDM XML 导出文件');
    return summary;
  }

  const seenFolders = new Set<string>();

  for (const block of connectionBlocks) {
    const connType = extractXmlTag(block, 'ConnectionType');
    const name = extractXmlTag(block, 'Name');
    const group = extractXmlTag(block, 'Group');

    if (connType.toLowerCase() === 'group') {
      const fullGroup = [group, name].filter(Boolean).join('\\');
      if (fullGroup) {
        vault.ensureFolderPath(fullGroup);
        if (!seenFolders.has(fullGroup)) {
          seenFolders.add(fullGroup);
          summary.foldersCreated++;
        }
      }
      continue;
    }

    if (!name) continue;

    const protocol = normalizeProtocol(connType);
    const url = extractXmlTag(block, 'WebBrowserUrl') || extractXmlTag(block, 'Url');
    const host = extractXmlTag(block, 'Host') || extractXmlTag(block, 'Url') || '';
    const rawPort =
      extractXmlTag(block, 'HostPort') ||
      extractXmlTag(block, 'Port') ||
      extractXmlTag(block, 'RDPPort');
    const port = Number(rawPort) || defaultPortForProtocol(protocol);
    const username = extractXmlTag(block, 'UserName') || extractXmlTag(block, 'Username');
    const domain = extractXmlTag(block, 'Domain');
    const clearPassword = extractXmlTag(block, 'ClearTextPassword');
    const notes = extractXmlTag(block, 'Description');

    let folderId: string | null = null;
    if (group) {
      folderId = vault.ensureFolderPath(group);
      if (!seenFolders.has(group)) {
        seenFolders.add(group);
        summary.foldersCreated++;
      }
    }

    const hasCustom = Boolean(username || domain || clearPassword);
    vault.saveEntry({
      folderId,
      name,
      protocol,
      host: protocol === 'web' ? '' : host,
      port,
      url: protocol === 'web' ? url || host : '',
      credentialMode: hasCustom ? 'custom' : 'inherit',
      credentialId: null,
      customUsername: username,
      customDomain: domain,
      customPassword: clearPassword,
      notes,
    });
    summary.entriesCreated++;
  }

  if (summary.entriesCreated > 0) {
    summary.warnings.push('提示：RDM .rdm 文件中的加密密码（SafePassword）受 RDM 专有密钥保护，如需保留明文密码建议从 RDM 导出时勾选包含明文凭据或改用 CSV。');
  }

  return summary;
}

/**
 * Password-encrypted DeskVault backup (.dvault)
 */
export function exportVaultToEncryptedPackage(vault: VaultService, exportPassword: string): string {
  if (!exportPassword || exportPassword.length < 4) {
    throw new Error('加密导出密码至少需要 4 位');
  }
  const plainJson = exportVaultToJson(vault, true);
  const salt = generateSaltHex();
  const key = deriveMasterKey(exportPassword, salt);
  const cipher = encryptString(plainJson, key);
  return JSON.stringify(
    {
      format: 'deskvault-encrypted-v1',
      kdf: 'scrypt',
      salt,
      payload: cipher,
      exportedAt: new Date().toISOString(),
    },
    null,
    2,
  );
}

export function importVaultFromEncryptedPackage(
  vault: VaultService,
  rawContent: string,
  importPassword: string,
): ImportSummary {
  const obj = JSON.parse(rawContent) as { format?: string; salt?: string; payload?: string };
  if (obj.format !== 'deskvault-encrypted-v1' || !obj.salt || !obj.payload) {
    throw new Error('不是有效的 DeskVault 加密备份文件 (.dvault)');
  }
  const key = deriveMasterKey(importPassword, obj.salt);
  let decrypted: string;
  try {
    decrypted = decryptString(obj.payload, key);
  } catch {
    throw new Error('解密失败：备份密码不正确');
  }
  return importVaultFromJson(vault, decrypted);
}

/**
 * Import from FinalShell JSON config file(s) (conn/*.json or exported array)
 */
export function importFromFinalShellJson(vault: VaultService, files: Array<{ name: string; content: string }>): ImportSummary {
  const summary: ImportSummary = { foldersCreated: 0, entriesCreated: 0, credentialsCreated: 0, warnings: [] };
  const folderId = vault.ensureFolderPath('FinalShell 导入');
  if (folderId) summary.foldersCreated = 1;

  for (const f of files) {
    try {
      const parsed = JSON.parse(f.content) as unknown;
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const host = String(rec.host || rec.ip || '').trim();
        const name = String(rec.name || host || f.name.replace(/\.json$/i, '')).trim();
        if (!host) continue;
        const rawType = String(rec.type || rec.protocol || '');
        const protocol: ProtocolType =
          rawType === '102' || rawType.toLowerCase().includes('rdp')
            ? 'rdp'
            : rawType.toLowerCase().includes('vnc')
              ? 'vnc'
              : 'ssh';
        const port = Number(rec.port) || defaultPortForProtocol(protocol);
        const username = String(rec.user_name || rec.username || '').trim();
        const notes = String(rec.description || rec.note || '').trim();
        vault.saveEntry({
          folderId,
          name,
          protocol,
          host,
          port,
          credentialMode: username ? 'custom' : 'inherit',
          credentialId: null,
          customUsername: username,
          notes,
        });
        summary.entriesCreated++;
      }
    } catch {
      summary.warnings.push(`跳过无法解析的文件：${f.name}`);
    }
  }
  if (summary.entriesCreated > 0) {
    summary.warnings.push('FinalShell 配置文件中的密文密码受其专有密钥保护，导入后请按需补填密码或绑定凭据库。');
  }
  return summary;
}

/**
 * Import from Xshell .xsh INI session files (supports multi-file selection)
 */
export function importFromXshellFiles(vault: VaultService, files: Array<{ name: string; content: string }>): ImportSummary {
  const summary: ImportSummary = { foldersCreated: 0, entriesCreated: 0, credentialsCreated: 0, warnings: [] };
  const folderId = vault.ensureFolderPath('Xshell 导入');
  if (folderId) summary.foldersCreated = 1;

  for (const f of files) {
    const clean = f.content.replace(/^\uFEFF/, '').replace(/\0/g, '');
    const kv = new Map<string, string>();
    for (const line of clean.split(/\r?\n/)) {
      const idx = line.indexOf('=');
      if (idx > 0) {
        kv.set(line.slice(0, idx).trim().toLowerCase(), line.slice(idx + 1).trim());
      }
    }
    const host = kv.get('host') || '';
    if (!host) {
      summary.warnings.push(`跳过缺少 Host 字段的文件：${f.name}`);
      continue;
    }
    const protocol = normalizeProtocol(kv.get('protocol') || 'ssh');
    const port = Number(kv.get('port')) || defaultPortForProtocol(protocol);
    const username = kv.get('username') || '';
    const notes = kv.get('description') || '';
    const name = f.name.replace(/\.xsh$/i, '');

    vault.saveEntry({
      folderId,
      name,
      protocol,
      host,
      port,
      credentialMode: username ? 'custom' : 'inherit',
      credentialId: null,
      customUsername: username,
      notes,
    });
    summary.entriesCreated++;
  }
  return summary;
}

/**
 * Import from MobaXterm .mxtsessions INI export
 */
export function importFromMobaXterm(vault: VaultService, rawContent: string): ImportSummary {
  const summary: ImportSummary = { foldersCreated: 0, entriesCreated: 0, credentialsCreated: 0, warnings: [] };
  const seenFolders = new Set<string>();
  let currentGroup = 'MobaXterm 导入';

  for (const rawLine of rawContent.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';')) continue;
    if (line.startsWith('[') && line.endsWith(']')) continue;

    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim();

    if (key.toLowerCase() === 'subrep') {
      currentGroup = val ? `MobaXterm 导入/${val.replace(/\\/g, '/')}` : 'MobaXterm 导入';
      continue;
    }
    if (key.toLowerCase() === 'imgnum') continue;

    // MobaXterm session format: #icon#type%host%port%user%...
    const hashMatch = val.match(/^#\d+#(\d+)%(.*)$/);
    if (!hashMatch) continue;
    const typeCode = Number(hashMatch[1]);
    const fields = hashMatch[2].split('%');
    const host = (fields[0] || '').trim();
    if (!host) continue;

    let protocol: ProtocolType = 'ssh';
    let port = 22;
    let username = '';

    if (typeCode === 0) {
      // SSH: %host%port%user...
      protocol = 'ssh';
      port = Number(fields[1]) || 22;
      username = (fields[2] || '').trim();
    } else if (typeCode === 1) {
      // Telnet
      protocol = 'telnet';
      port = Number(fields[1]) || 23;
    } else if (typeCode === 4) {
      // RDP: %host%port%user...
      protocol = 'rdp';
      port = Number(fields[1]) || 3389;
      username = (fields[2] || '').trim();
    } else if (typeCode === 5) {
      // VNC
      protocol = 'vnc';
      port = Number(fields[1]) || 5900;
    } else if (typeCode === 7) {
      // SFTP
      protocol = 'sftp';
      port = Number(fields[1]) || 22;
      username = (fields[2] || '').trim();
    } else {
      continue;
    }

    const folderId = vault.ensureFolderPath(currentGroup);
    if (folderId && !seenFolders.has(currentGroup)) {
      seenFolders.add(currentGroup);
      summary.foldersCreated++;
    }

    vault.saveEntry({
      folderId,
      name: key,
      protocol,
      host,
      port,
      credentialMode: username ? 'custom' : 'inherit',
      credentialId: null,
      customUsername: username,
    });
    summary.entriesCreated++;
  }

  return summary;
}
