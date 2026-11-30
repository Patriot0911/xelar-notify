# Sources and verification

Load when: researching guidance or deciding whether a recommendation is authoritative.

## Source priority

1. **Standards and official guidance**
   - OWASP: ASVS (current version), Top 10, API Security Top 10, Cheat Sheet Series (Authentication, Session, JWT, OAuth2, SSRF Prevention, Input Validation, Logging, Secrets Management, Docker, NodeJS, REST).
   - NIST (SP 800-63B for authentication, SP 800-38D for GCM), CWE entries for classification.
2. **Vendor / framework docs** — NestJS security (helmet, CORS, rate limiting, auth), Node.js security best practices, TypeORM, Passport/`@nestjs/jwt`, discord.js, Twitch EventSub docs (signature verification, replay protection), Discord developer docs (OAuth2, webhooks, allowed mentions), RabbitMQ access control/TLS, Redis ACL, Docker and GitHub Actions security hardening.
3. **Vulnerability data** — GitHub Advisory Database, NVD, `npm audit` output.
4. **Third-party** articles, blog posts, Stack Overflow — only to illustrate or fill gaps; label them as third-party.

## Verification rules

- Fetch the source in this session before relying on it; record URL and access date.
- Prefer the current version of a standard; state the version (e.g. "ASVS 5.0 V…").
- When sources disagree, present both and justify the choice.
- Don't recommend a library or config option without confirming it exists in the version the project uses (`package.json` / `npm ls`).
