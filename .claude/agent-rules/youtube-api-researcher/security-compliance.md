# Security and compliance

Load when: the task involves OAuth, account linking, scopes, tokens, app verification, storing YouTube data, or posting on a user's behalf.

## Always cover

- **Scopes** — the minimal scope per capability; whether Google classes it as sensitive or restricted.
- **App verification** — consent screen requirements, Testing vs Production behaviour, user caps for unverified apps, security assessment if required, typical lead time.
- **Tokens** — offline access, refresh token lifetime and expiry triggers, revocation, per-client token limits, secure storage and refresh strategy.
- **Account model** — Google account vs brand account vs channel; how a user with several channels links each one.
- **Developer Policies** — data retention/refresh limits, deletion on revocation, privacy policy requirements, attribution/branding, consent before acting on a user's behalf, project-per-application rules.
- **Quota audit** — what triggers it and what it checks.

Flag every policy rule that conflicts with current Xelar behaviour (e.g. how long delivery logs keep content).
