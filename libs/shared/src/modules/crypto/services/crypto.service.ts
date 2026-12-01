import type { AppConfig } from '@libs/config';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  decryptValue,
  deriveEncryptionKey,
  encryptValue,
  isEncryptedValue,
} from '../aes-gcm';

@Injectable()
export class CryptoService {
  private readonly key: Buffer;

  constructor(configService: ConfigService<AppConfig>) {
    this.key = deriveEncryptionKey(
      configService.get<string>('ENCRYPTION_KEY')!,
      configService.get<string>('ENCRYPTION_SALT')!,
    );
  }

  isEncrypted(value: string): boolean {
    return isEncryptedValue(value);
  }

  /**
   * Encrypts a secret for storage. Idempotent: a value that is already an
   * encrypted envelope is returned unchanged, so entities loaded without
   * decryption can be saved back safely.
   */
  encrypt(plaintext: string): string {
    if (isEncryptedValue(plaintext)) {
      return plaintext;
    }
    return encryptValue(this.key, plaintext);
  }

  /**
   * Decrypts a stored secret. Throws when the value is not an encrypted
   * envelope or fails GCM authentication — plaintext is never passed through
   * (see docs/security/findings/SEC-002-plaintext-oauth-tokens.md).
   */
  decrypt(ciphertext: string): string {
    return decryptValue(this.key, ciphertext);
  }
}
