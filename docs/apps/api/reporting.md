# api — statistics, public showcase, streamers admin

Read when: working on dashboard numbers, the public welcome-page data, or admin streamer screens.

Modules: `statistics`, `public`, `streamers` in `apps/api/src/modules/`.

## `statistics` (`api/statistics`, any authenticated user)

`GET platform`, `GET daily` (last 7 days), `GET me`, `GET top-streamers` (top 5 by notifications), `GET notification-split` (bot vs webhook). All computed from PostgreSQL and cached in Redis for 20 minutes (`statistics:*`).

## `public` (`api/public/streamers`, unauthenticated)

`GET showcase` — top 20 streamers by sent notifications in the last 30 days (ties by last notification, then newest), plus platform stats. Only streamers that are not `isInternal` and have at least one `verified` subscription.

- Cached with `RedisService.getOrSet` (stampede-safe) for 10 min under `public:streamers-showcase:v2`; HTTP `Cache-Control: public, max-age=60, s-maxage=600, stale-while-revalidate=300`.
- **Never expose internal data here** (ids, counters, owners). Activity counts are used for ordering only.
- When the payload shape changes, bump the key version in `redis.constants.ts`.
- Call `PublicStreamersService.invalidate()` when something affecting the list changes (`StreamersService.update` already does it for `isInternal`).

## `streamers` (`api/streamers`, `Permission.ADMIN`)

List/search streamers, get one, `PATCH` (`isInternal` only), `POST :id/sync` (re-fetch profile from Twitch), `GET :id/notification-logs`.
