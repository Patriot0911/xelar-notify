import { EncryptStoredTokens1783500000000 } from '../migrations/1783500000000-encrypt-stored-tokens';
import {
  decryptValue,
  deriveEncryptionKey,
  encryptValue,
  isEncryptedValue,
} from '../../../shared/src/modules/crypto/aes-gcm';

type Table = Record<string, Record<string, string | null>>;

// Minimal in-memory stand-in for the two queries the migration issues.
const makeQueryRunner = (tables: Record<string, Table>) => ({
  query: jest.fn((sql: string, params?: unknown[]) => {
    const select = /SELECT "id", "(\w+)" AS "value" FROM "(\w+)"/.exec(sql);
    if (select) {
      const [, column, table] = select;
      return Promise.resolve(
        Object.entries(tables[table] ?? {})
          .filter(([, row]) => row[column])
          .map(([id, row]) => ({ id, value: row[column] })),
      );
    }
    const update = /UPDATE "(\w+)" SET "(\w+)" = \$1 WHERE "id" = \$2/.exec(sql);
    if (update) {
      const [, table, column] = update;
      tables[table][params![1] as string][column] = params![0] as string;
      return Promise.resolve([]);
    }
    throw new Error(`unexpected query ${sql}`);
  }),
});

describe('EncryptStoredTokens1783500000000', () => {
  const env = { ...process.env };
  const key = deriveEncryptionKey('migration-key', 'migration-salt');

  beforeEach(() => {
    process.env.ENCRYPTION_KEY = 'migration-key';
    process.env.ENCRYPTION_SALT = 'migration-salt';
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    process.env = { ...env };
    jest.restoreAllMocks();
  });

  it('encrypts plaintext rows and leaves encrypted rows untouched (idempotent)', async () => {
    const alreadyEncrypted = encryptValue(key, 'refresh-1');
    const tables: Record<string, Table> = {
      users: {
        u1: { discord_access_token: 'access-1', discord_refresh_token: alreadyEncrypted, twitch_access_token: null, twitch_refresh_token: null },
      },
      twitch_apps: {
        a1: { client_secret: 'client-secret', webhook_secret: 'webhook-secret', access_token: 'app-token' },
      },
    };
    const migration = new EncryptStoredTokens1783500000000();

    await migration.up(makeQueryRunner(tables) as any);

    expect(tables.users.u1.discord_refresh_token).toBe(alreadyEncrypted);
    expect(tables.users.u1.twitch_access_token).toBeNull();
    for (const [table, column, plain] of [
      ['users', 'discord_access_token', 'access-1'],
      ['twitch_apps', 'client_secret', 'client-secret'],
      ['twitch_apps', 'webhook_secret', 'webhook-secret'],
      ['twitch_apps', 'access_token', 'app-token'],
    ] as const) {
      const row = table === 'users' ? tables.users.u1 : tables.twitch_apps.a1;
      expect(isEncryptedValue(row[column]!)).toBe(true);
      expect(decryptValue(key, row[column]!)).toBe(plain);
    }

    const snapshot = JSON.stringify(tables);
    await migration.up(makeQueryRunner(tables) as any);
    expect(JSON.stringify(tables)).toBe(snapshot);
  });

  it('aborts when existing ciphertext was made with a different key', async () => {
    const foreign = encryptValue(deriveEncryptionKey('other', 'other'), 'x');
    const tables: Record<string, Table> = {
      users: { u1: { discord_access_token: foreign } },
      twitch_apps: {},
    };
    await expect(new EncryptStoredTokens1783500000000().up(makeQueryRunner(tables) as any))
      .rejects.toThrow(/different key/);
  });

  it('aborts without key material', async () => {
    delete process.env.ENCRYPTION_KEY;
    await expect(new EncryptStoredTokens1783500000000().up(makeQueryRunner({ users: {}, twitch_apps: {} }) as any))
      .rejects.toThrow();
  });
});
