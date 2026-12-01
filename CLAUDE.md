# Xelar Notify — backend

NestJS monorepo that turns streamer events (Twitch EventSub today; YouTube and Telegram planned) into Discord bot messages and webhooks. Four services — `api`, `webhook-receiver`, `notification-worker`, `discord-bot` — connected by RabbitMQ and TCP RPC, with PostgreSQL (TypeORM) and Redis.

## How to use this file

This file is an index. **Do not read all docs up front.** Open only the files whose "Read when" matches the task, then the code they point to.

## Bookmarks

### Project-wide

| Doc | Read when the task... |
|---|---|
| [docs/overview.md](docs/overview.md) | needs domain context or a glossary term (subscription, notification, cost type, credits, internal app) |
| [docs/architecture.md](docs/architecture.md) | crosses service boundaries, adds a service, or changes inter-service flow |
| [docs/messaging.md](docs/messaging.md) | adds/changes a RabbitMQ queue or pattern, a TCP RPC call, or a Redis key |
| [docs/data-model.md](docs/data-model.md) | touches entities, enums, migrations, or queries |
| [docs/infrastructure.md](docs/infrastructure.md) | runs the project, adds env vars, changes Docker/CI, or writes migrations |
| [docs/libs.md](docs/libs.md) | uses or changes `libs/*` |
| [docs/known-issues.md](docs/known-issues.md) | debugs odd behaviour, or edits code listed there |
| [docs/verification/failures.md](docs/verification/failures.md) | works in an area that had verification failures, or records a new one |
| [docs/verification/test-matrix.md](docs/verification/test-matrix.md) | needs to know what is tested (baseline unit / integration / e2e coverage) |

### Services

| Doc | Scope |
|---|---|
| [docs/apps/api.md](docs/apps/api.md) | api bootstrap, module map, module anatomy, shared HTTP helpers — start here for any api task |
| [docs/apps/api/auth-and-access.md](docs/apps/api/auth-and-access.md) | login, JWT/sessions, account linking, RBAC, admin users |
| [docs/apps/api/discord.md](docs/apps/api/discord.md) | Discord OAuth tokens, guilds, guild access rules, guild balance |
| [docs/apps/api/twitch.md](docs/apps/api/twitch.md) | Twitch Helix, app pool, EventSub lifecycle, crons, admin subscriptions |
| [docs/apps/api/notifications.md](docs/apps/api/notifications.md) | notification CRUD, pricing/charging, payload validation, logs, bot RPC handlers |
| [docs/apps/api/reporting.md](docs/apps/api/reporting.md) | statistics, public showcase, admin streamers |
| [docs/apps/webhook-receiver.md](docs/apps/webhook-receiver.md) | inbound EventSub: verification, dedup, forwarding |
| [docs/apps/notification-worker.md](docs/apps/notification-worker.md) | fan-out, game filters, template variables, delivery logs |
| [docs/apps/discord-bot.md](docs/apps/discord-bot.md) | slash commands, decorators, delivery, guild/channel sync |

### Research and security

| Location | Content |
|---|---|
| [docs/research/youtube/](docs/research/youtube/) | YouTube API integration research reports |
| `.private/security/` | **gitignored, local only** (rule S1). Security findings register (`findings.md`), per-finding threat reports, audit summaries, threat model — read when a task touches auth, secrets, webhooks or other security-sensitive code; may be absent on a fresh clone |
| [SECURITY.md](SECURITY.md) | public vulnerability reporting policy |
| `.claude/agents/youtube-api-researcher.md` | subagent for new YouTube API research (rules in `.claude/agent-rules/youtube-api-researcher/`) |
| `.claude/agents/security-auditor.md` | subagent for security audits, threat reports and reference fixes (rules in `.claude/agent-rules/security-auditor/`) |
| `.claude/agents/test-verifier.md` | the verifier of rule T1: writes and runs unit, integration and e2e tests, reports in `docs/verification/reports/` (rules in `.claude/agent-rules/test-verifier/`) |

## Essentials (always true)

- Commands: `npm run start:dev`, `npm run lint`, `npm run format`, `npm run migration:generate <Name>`, `npm run migration:run`.
- Schema changes always go through a migration (`synchronize: false`).
- Import shared code via `@libs/*` aliases.
- Keep docs in sync: when you add or change a module, queue, RPC pattern, Redis key, entity or env var, update the matching doc above.

## Project rules (apply to every agent and session)

These rules are mandatory. The one-line summary always applies. Open the rule file when its trigger matches the task.

| ID | Rule (summary) | Open the file when | File |
|---|---|---|---|
| G1 | **Never commit.** No commit, push, merge, rebase or tag; leave changes in the working tree. Only the user's own explicit request lifts this. | doing any git operation | [.claude/project-rules/git.md](.claude/project-rules/git.md) |
| T1 | **Tests only at the verification stage, written and run only by the verifier.** Developers don't write or run tests. A failure is logged in `docs/verification/failures.md` and handed back to the developer agent. | changing code, finishing a task, or verifying | [.claude/project-rules/testing-and-verification.md](.claude/project-rules/testing-and-verification.md) |
| C1 | **Comment only for complex functions, non-trivial business logic, or external-API quirks.** Never comment line by line or restate the code. | writing or editing code | [.claude/project-rules/code-comments.md](.claude/project-rules/code-comments.md) |
| S1 | **Security details stay private: the repo is public.** Findings, threat models and security verification reports go to gitignored `.private/`; tracked files may carry only a `SEC-NNN` id and descriptions of implemented protections, never anything about open issues. | finding, documenting, fixing or verifying a security issue | [.claude/project-rules/security-disclosure.md](.claude/project-rules/security-disclosure.md) |

Agent-specific rules (`.claude/agent-rules/<agent>/`) add to these and never override them.
