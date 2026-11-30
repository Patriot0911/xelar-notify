# Fit with Xelar Notify architecture

Load when: the task asks for a recommendation, a design, or how a YouTube capability would be implemented in this codebase.

## Current system (Twitch)

NestJS microservices connected by RabbitMQ; PostgreSQL + TypeORM; Redis.

- `webhook-receiver` — ingests Twitch EventSub push events: signature verification, Redis dedup, publish to RabbitMQ.
- `notification-worker` — matches events to configured destinations, applies filters and templates, logs deliveries, dispatches webhooks.
- `discord-bot` — delivers Discord messages, serves slash commands (TCP RPC to `api`).
- `api` — REST admin surface: auth (incl. Discord OAuth), Twitch app and streamer management, destination configuration.

For details, use the bookmarks in `CLAUDE.md`: usually `docs/architecture.md`, `docs/apps/webhook-receiver.md` and `docs/apps/api/twitch.md` (the reference pattern for a new platform). Read code only to check how a specific Twitch flow works; do not read code speculatively.

## Design goals

Push-based where possible, no wasteful polling, least privilege, auditable.

## Per-option checklist

For each option, state:

- Which service owns it (existing or a new one, and why).
- Whether it needs a public callback URL.
- How authenticity is verified (signature, challenge, token).
- How events are deduplicated.
- What must be persisted in PostgreSQL (tokens, subscription leases, channel IDs, quota counters).
- Where it differs from the Twitch pattern and whether that pattern can be reused.
