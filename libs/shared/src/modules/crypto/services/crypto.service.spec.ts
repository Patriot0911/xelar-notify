import { ConfigService } from '@nestjs/config';
import { CryptoService } from './crypto.service';
import { ENCRYPTED_PREFIX, isEncryptedValue } from '../aes-gcm';

const makeService = (key = 'test-key', salt = 'test-salt') =>
  new CryptoService({
    get: (name: string) => ({ ENCRYPTION_KEY: key, ENCRYPTION_SALT: salt })[name],
  } as unknown as ConfigService);

describe('CryptoService', () => {
  const service = makeService();

  it('round-trips a value through AES-GCM', () => {
    const encrypted = service.encrypt('oauth-token');
    expect(encrypted.startsWith(ENCRYPTED_PREFIX)).toBe(true);
    expect(encrypted).not.toContain('oauth-token');
    expect(service.decrypt(encrypted)).toBe('oauth-token');
  });

  it('uses a fresh IV per encryption', () => {
    expect(service.encrypt('same')).not.toBe(service.encrypt('same'));
  });

  it('is idempotent for values that are already encrypted', () => {
    const encrypted = service.encrypt('oauth-token');
    expect(service.encrypt(encrypted)).toBe(encrypted);
  });

  it('encrypts plaintext that merely starts with the prefix', () => {
    const tricky = 'enc:not-really-encrypted!';
    const encrypted = service.encrypt(tricky);
    expect(encrypted).not.toBe(tricky);
    expect(service.decrypt(encrypted)).toBe(tricky);
  });

  it('refuses to pass plaintext through decrypt', () => {
    expect(() => service.decrypt('plain-token')).toThrow();
  });

  it('rejects tampered ciphertext', () => {
    const encrypted = service.encrypt('oauth-token');
    const raw = Buffer.from(encrypted.slice(ENCRYPTED_PREFIX.length), 'base64');
    raw[raw.length - 1] ^= 0xff;
    const tampered = ENCRYPTED_PREFIX + raw.toString('base64');
    expect(isEncryptedValue(tampered)).toBe(true);
    expect(() => service.decrypt(tampered)).toThrow();
  });

  it('rejects ciphertext produced with another key', () => {
    const other = makeService('other-key');
    expect(() => service.decrypt(other.encrypt('oauth-token'))).toThrow();
  });

  it('fails fast without key material', () => {
    expect(() => makeService('', '')).toThrow();
  });
});
