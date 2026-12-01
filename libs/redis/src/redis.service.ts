import { HttpException, Injectable, Inject, ServiceUnavailableException } from '@nestjs/common';
import { REDIS_CHANNEL_CLIENT, REDIS_CLIENT } from './redis.constants';
import Redis from 'ioredis';

const GET_OR_SET_POLL_MS = 100;
const GET_OR_SET_FAILURE_MS = 1_000;

@Injectable()
export class RedisService {
  constructor(
    @Inject(REDIS_CLIENT)
    private readonly client: Redis,
    @Inject(REDIS_CHANNEL_CLIENT)
    private readonly subscriber: Redis,
  ) {}

  async publish(channel: string, message: string): Promise<void> {
    await this.client.publish(channel, message);
  }

  async subscribe(channel: string, handler: (message: string) => void): Promise<void> {
    await this.subscriber.subscribe(channel);
    this.subscriber.on('message', (ch, msg) => {
      if (ch === channel) handler(msg);
    });
  }

  async unsubscribe(channel: string): Promise<void> {
    await this.subscriber.unsubscribe(channel);
  }

  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    const serialized = JSON.stringify(value);
    if (ttlSeconds) {
      await this.client.set(key, serialized, 'EX', ttlSeconds);
    } else {
      await this.client.set(key, serialized);
    }
  }

  /**
   * Stampede guard: only the holder of `lock:{key}` runs the resolver; everyone else polls the cache.
   * A resolver that fails with a non-4xx error leaves `failed:{key}` for a moment: callers that see it get a retryable 503 at once
   * instead of each repeating the failing call. A waiter that sees neither a value nor a free lock within
   * `waitMs` also gets a 503; the resolver never runs without the lock.
   */
  async getOrSet<T>(
    cacheKey: string,
    resolver: () => Promise<T>,
    ttl: number,
    waitMs = 10_000,
  ): Promise<T> {
    const cached = await this.get<T>(cacheKey);
    if (cached !== null) {
      return cached;
    }

    const lockKey = `lock:${cacheKey}`;
    const failedKey = `failed:${cacheKey}`;
    const lockTtl = Math.ceil(waitMs / 1000) + 5;
    const deadline = Date.now() + waitMs;

    while (true) {
      if (await this.exists(failedKey)) {
        throw new ServiceUnavailableException('Resource is temporarily unavailable, please retry');
      }
      if (await this.setNX(lockKey, '1', lockTtl)) {
        return this.resolveUnderLock(cacheKey, lockKey, resolver, ttl);
      }

      const value = await this.waitWhileLocked<T>(cacheKey, lockKey, deadline);
      if (value !== null) {
        return value;
      }
      if (Date.now() >= deadline) {
        throw new ServiceUnavailableException('Resource is busy, please retry');
      }
    }
  }

  private async resolveUnderLock<T>(
    cacheKey: string,
    lockKey: string,
    resolver: () => Promise<T>,
    ttl: number,
  ): Promise<T> {
    try {
      const cached = await this.get<T>(cacheKey);
      if (cached !== null) return cached;

      let result: T;
      try {
        result = await resolver();
      } catch (e) {
        // 4xx are answers (no access, not found) that waiters should get themselves, not a 503.
        const isClientError = e instanceof HttpException && e.getStatus() < 500;
        if (!isClientError) {
          await this.setForMs(`failed:${cacheKey}`, '1', GET_OR_SET_FAILURE_MS);
        }
        throw e;
      }
      await this.set(cacheKey, result, ttl);
      return result;
    } finally {
      await this.delete(lockKey);
    }
  }

  /** Polls until the value appears (returns it), the lock is released or the deadline passes (returns null). */
  private async waitWhileLocked<T>(cacheKey: string, lockKey: string, deadline: number): Promise<T | null> {
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, GET_OR_SET_POLL_MS));
      const value = await this.get<T>(cacheKey);
      if (value !== null) return value;
      if (!(await this.exists(lockKey))) return null;
    }
    return null;
  }

  async get<T>(key: string): Promise<T | null> {
    const value = await this.client.get(key);
    if (!value) return null;
    return JSON.parse(value) as T;
  }

  /** Atomically reads and deletes a key (Redis >= 6.2), so a value can be consumed only once. */
  async getDel<T>(key: string): Promise<T | null> {
    const value = await this.client.getdel(key);
    if (!value) return null;
    return JSON.parse(value) as T;
  }

  async setForMs<T>(key: string, value: T, ttlMs: number): Promise<void> {
    await this.client.set(key, JSON.stringify(value), 'PX', ttlMs);
  }

  /** Remaining TTL in ms; negative when the key is missing (-2) or has no expiry (-1). */
  async pttl(key: string): Promise<number> {
    return this.client.pttl(key);
  }

  async exists(key: string): Promise<boolean> {
    return (await this.client.exists(key)) === 1;
  }

  async delete(key: string): Promise<void> {
    await this.client.del(key);
  }

  async setNX<T>(key: string, value: T, ttlSeconds: number): Promise<boolean> {
    const serialized = JSON.stringify(value);
    const result = await this.client.set(key, serialized, 'EX', ttlSeconds, 'NX');
    return result === 'OK';
  }

  async deleteByPattern(pattern: string): Promise<void> {
    const keys = await this.client.keys(pattern);
    if (keys.length) await this.client.del(keys);
  }

  async onModuleDestroy() {
    await this.client.quit();
    await this.subscriber.quit();
  }
}