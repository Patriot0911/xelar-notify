import * as crypto from 'crypto';

// Dependency-free AES-256-GCM primitives shared by CryptoService and by
// TypeORM migrations (which run without Nest DI or path aliases).
// Format: "enc:" + base64(iv[16] | authTag[16] | ciphertext).

export const ENCRYPTED_PREFIX = 'enc:';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const TAG_LENGTH = 16;
const KEY_LENGTH = 32;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export function deriveEncryptionKey(secret: string, salt: string): Buffer {
  if (!secret || !salt) {
    throw new Error('ENCRYPTION_KEY and ENCRYPTION_SALT must be set');
  }
  return crypto.scryptSync(secret, salt, KEY_LENGTH);
}

/**
 * True when the value has the envelope shape produced by `encryptValue`.
 * Shape only — authenticity is proven by `decryptValue` (GCM tag check).
 */
export function isEncryptedValue(value: string): boolean {
  if (!value.startsWith(ENCRYPTED_PREFIX)) {
    return false;
  }
  const body = value.slice(ENCRYPTED_PREFIX.length);
  if (!BASE64_RE.test(body)) {
    return false;
  }
  return Buffer.from(body, 'base64').length > IV_LENGTH + TAG_LENGTH;
}

export function encryptValue(key: Buffer, plaintext: string): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return ENCRYPTED_PREFIX + Buffer.concat([iv, tag, encrypted]).toString('base64');
}

export function decryptValue(key: Buffer, ciphertext: string): string {
  if (!isEncryptedValue(ciphertext)) {
    throw new Error('Value is not in the encrypted format');
  }
  const buffer = Buffer.from(ciphertext.slice(ENCRYPTED_PREFIX.length), 'base64');
  const iv = buffer.subarray(0, IV_LENGTH);
  const tag = buffer.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const encrypted = buffer.subarray(IV_LENGTH + TAG_LENGTH);

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}
