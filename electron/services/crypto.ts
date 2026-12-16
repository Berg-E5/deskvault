import crypto from 'crypto';

const VERIFIER_PLAINTEXT = 'DESKVAULT_VAULT_OK_V1';
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 };

export function generateSaltHex(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function deriveMasterKey(password: string, saltHex: string): Buffer {
  return crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 32, SCRYPT_OPTIONS);
}

export function encryptString(plaintext: string, key: Buffer): string {
  if (!plaintext) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptString(ciphertext: string, key: Buffer): string {
  if (!ciphertext) return '';
  if (!ciphertext.startsWith('v1:')) {
    return ciphertext;
  }
  const parts = ciphertext.split(':');
  if (parts.length !== 4) {
    throw new Error('Malformed encrypted payload');
  }
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const data = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return decrypted.toString('utf8');
}

export function createVerifier(key: Buffer): string {
  return encryptString(VERIFIER_PLAINTEXT, key);
}

export function verifyMasterKey(verifierEnc: string, key: Buffer): boolean {
  try {
    return decryptString(verifierEnc, key) === VERIFIER_PLAINTEXT;
  } catch {
    return false;
  }
}
