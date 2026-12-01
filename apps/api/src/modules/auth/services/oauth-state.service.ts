import { BadRequestException, Injectable } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { oauthState, RedisService } from '@libs/redis';

export type TOAuthProvider = 'discord' | 'twitch';
export type TOAuthIntent = 'login' | 'link';

interface IStoredOAuthState {
  provider: TOAuthProvider;
  intent: TOAuthIntent;
  userId: string | null;
}

const OAUTH_STATE_TTL = 10 * 60; // 10 min

/**
 * OAuth `state` (RFC 6749 §10.12). Each authorization gets a single-use random value that records the
 * provider, the intent and, for linking, the user who started it. The callback must present it back:
 * this stops a callback URL crafted from someone else's authorization (login CSRF, forced linking).
 * Binding to the browser is done by the frontend, which keeps the value in sessionStorage and compares
 * it with the callback's `state` before calling the API.
 */
@Injectable()
export class OAuthStateService {
  constructor(private readonly redis: RedisService) {}

  async issue(provider: TOAuthProvider, intent: TOAuthIntent, userId: string | null = null): Promise<string> {
    const state = randomBytes(32).toString('base64url');
    await this.redis.set<IStoredOAuthState>(oauthState(state), { provider, intent, userId }, OAUTH_STATE_TTL);
    return state;
  }

  async consume(
    state: string | undefined,
    provider: TOAuthProvider,
    intent: TOAuthIntent,
    userId: string | null = null,
  ): Promise<void> {
    const stored = state ? await this.redis.getDel<IStoredOAuthState>(oauthState(state)) : null;
    if (
      !stored
      || stored.provider !== provider
      || stored.intent !== intent
      || stored.userId !== userId
    ) {
      throw new BadRequestException('Authorization expired or was not started from this session. Please try again.');
    }
  }
}
