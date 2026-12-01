import { MigrationInterface, QueryRunner } from "typeorm";
// Relative import: migrations run via typeorm-ts-node-commonjs without path aliases.
import {
    decryptValue,
    deriveEncryptionKey,
    encryptValue,
    isEncryptedValue,
} from "../../../shared/src/modules/crypto/aes-gcm";

// Every column that holds an OAuth token or app secret (SEC-002).
const SECRET_COLUMNS: ReadonlyArray<{ table: string; column: string }> = [
    { table: 'users',       column: 'discord_access_token' },
    { table: 'users',       column: 'discord_refresh_token' },
    { table: 'users',       column: 'twitch_access_token' },
    { table: 'users',       column: 'twitch_refresh_token' },
    { table: 'twitch_apps', column: 'client_secret' },
    { table: 'twitch_apps', column: 'webhook_secret' },
    { table: 'twitch_apps', column: 'access_token' },
];

/**
 * Encrypts plaintext tokens/secrets at rest with the same AES-256-GCM envelope
 * as CryptoService. Idempotent: values already in the "enc:" envelope are left
 * untouched, but each one is test-decrypted first so a wrong ENCRYPTION_KEY /
 * ENCRYPTION_SALT aborts the migration (and its transaction) instead of mixing keys.
 * Requires ENCRYPTION_KEY and ENCRYPTION_SALT in the environment.
 */
export class EncryptStoredTokens1783500000000 implements MigrationInterface {
    name = 'EncryptStoredTokens1783500000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        const key = deriveEncryptionKey(
            process.env.ENCRYPTION_KEY ?? '',
            process.env.ENCRYPTION_SALT ?? '',
        );

        for (const { table, column } of SECRET_COLUMNS) {
            const rows: Array<{ id: string; value: string }> = await queryRunner.query(
                `SELECT "id", "${column}" AS "value" FROM "${table}" WHERE "${column}" IS NOT NULL AND "${column}" <> ''`,
            );

            let encrypted = 0;
            for (const row of rows) {
                if (isEncryptedValue(row.value)) {
                    try {
                        decryptValue(key, row.value);
                    } catch {
                        throw new Error(
                            `EncryptStoredTokens: ${table}.${column} id=${row.id} is encrypted with a different key; check ENCRYPTION_KEY/ENCRYPTION_SALT`,
                        );
                    }
                    continue;
                }
                await queryRunner.query(
                    `UPDATE "${table}" SET "${column}" = $1 WHERE "id" = $2`,
                    [encryptValue(key, row.value), row.id],
                );
                encrypted++;
            }
            console.log(`EncryptStoredTokens: ${table}.${column} encrypted=${encrypted} total=${rows.length}`);
        }
    }

    public async down(): Promise<void> {
        // Intentionally irreversible: writing secrets back as plaintext would undo SEC-002.
        // Application code from before this migration can still read encrypted values
        // (its decrypt() handled the "enc:" envelope), so a code rollback does not need it.
    }
}
