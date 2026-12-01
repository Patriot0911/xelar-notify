# Rule S1 — Security details stay private (the repository is public)

Applies to: every agent and session that finds, documents, fixes or verifies a security issue, or edits files that mention one.

## Why

This repository is public. A finding with a code location, an attack scenario or a list of what is still unfixed is a ready-made attack guide. It stays readable after deletion (git history, forks, caches), so it must never reach a tracked file in the first place.

## Where things go

| Content | Location | Tracked? |
|---|---|---|
| Findings register, per-finding threat reports, audit summaries, secure-design reviews | `.private/security/` (`findings.md`, `findings/`, `audits/`, `designs/`) | no (gitignored) |
| Project threat model / attack surface | `.private/security/attack-surface.md` | no |
| Verification reports for security fixes | `.private/verification/reports/` | no |
| How to report a vulnerability | `SECURITY.md` | yes |

`.private/` exists only on machines that have it. If it is missing, create it; never fall back to `docs/`.

## Allowed in tracked files (code, `docs/`, `.claude/`, tests)

- A finding **id** (`SEC-NNN`) as a cross-reference, with no title or description.
- Comments and docs that describe **implemented** protective behaviour as a rule of the system ("look up by `discordId` only, never by email"), once the fix is in the working tree.
- Generic checklists and methods that are not tied to a weakness of this codebase.

## Never in tracked files

- Anything about an **open** (unfixed, or fixed but not yet deployed) issue: titles, locations, scenarios, "open: …" lists, TODOs that describe the weakness.
- Exploit steps, proof-of-concept requests, payloads, or reproduction commands.
- Links to files in `.private/` (they are dead links for everyone else; refer to the id instead).
- Secret values (already covered by the auditor rules).

## Commit messages and PRs

The user commits (G1), but when you suggest a commit message or PR text for a security fix, keep it neutral: what behaviour changed, not what an attacker could do. Name no open issues.

## Before finishing a task that touched security

Run `git grep -n -E "SEC-0[0-9]{2}|\.private/"` and check each hit against the lists above.
