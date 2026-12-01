# Rule C1 — Comment only where it earns its place

Applies to: every agent writing or editing code.

## Rule

Code should explain itself through names and structure. Add a comment **only** where a reader could not understand the *why* from the code alone.

## Comment when

- **The function is complex**: a non-obvious algorithm, concurrency, locking, or ordering that matters. Example: why `update` is used instead of `save` to avoid overwriting a concurrent status change.
- **The business logic is non-trivial**: pricing, charging, access rules, state transitions, or a rule that looks wrong but is intentional.
- **An external API forces it**: Twitch, Discord, YouTube, RabbitMQ quirks, limits or required formats. Link the doc. Example: the EventSub HMAC message format, a Cloudflare client-IP header.
- **It is a deliberate workaround or a known limitation.** Say why, and link the issue or finding id (e.g. `SEC-001`, `C2`).
- **It documents a public contract** of a shared lib or of a payload consumed by another service, when the type alone is not enough.

## Do not

- Comment each line, or every function, by default.
- Restate what the code does (`// increment counter`, `// get user by id`).
- Leave commented-out code; git keeps history.
- Add a `TODO` without context. If one is needed, say what is missing and why it is deferred.
- Write a changelog in comments (`// changed by …`, `// fixed bug …`); that belongs in the diff and the docs.

## Style

- Write comments in English.
- Put a short block comment above the function or block it explains. Avoid trailing comments except for very short notes on constants (units, e.g. `// 20 min`).
- Keep comments true. When you change code, update or delete its comments.
