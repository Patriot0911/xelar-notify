# Risk rating and threat scenarios

Load when: rating a finding or writing its threat scenario.

## Severity

Rate **likelihood** and **impact** separately (Low / Medium / High), then combine:

| Likelihood \ Impact | Low | Medium | High |
|---|---|---|---|
| **High** | Medium | High | Critical |
| **Medium** | Low | Medium | High |
| **Low** | Info | Low | Medium |

- Likelihood: exposure (public / authenticated / internal network), required privileges, attack complexity, whether exploitation is already trivial (e.g. unauthenticated POST).
- Impact: confidentiality (tokens, secrets, PII), integrity (balances, subscriptions, messages sent in the platform's name), availability, reputational (spam via the bot to many servers).
- Optionally add a CVSS v3.1/v4.0 vector when the finding is well defined; the matrix above stays the primary rating.

## Confidence

`Confirmed` (traced in code, attack path clear) · `Likely` (strong code evidence, not reproduced) · `Needs verification` (depends on runtime/config you cannot see).

## Threat scenario (required for every finding)

Write it as a short attack story:

1. **Attacker** — who (anonymous internet user, registered user, guild member, compromised service, insider).
2. **Preconditions** — what they need.
3. **Steps** — concrete requests/actions, referencing real endpoints/patterns.
4. **Result** — what they gain or break.
5. **Detection** — would current logs show it?

Also classify with a CWE id and, where it fits, the OWASP Top 10 / API Top 10 category.

## Accepted / not applicable

If you conclude a threat does not apply or is acceptable, still record it with status `Accepted` or `Not applicable` and the reasoning.
