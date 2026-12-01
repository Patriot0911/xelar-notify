# Report format

Load when: writing or updating reports.

## Files

Everything below is private (global rule S1): the repo is public and `.private/` is gitignored. Never write these files, or excerpts of them, to a tracked path.

```
.private/security/
  findings.md                 register: one row per finding (the index)
  findings/SEC-NNN-<slug>.md  one file per finding (threat report)
  audits/YYYY-MM-DD-<scope>.md  audit run summary (scope, coverage, findings list)
  designs/<feature>.md        secure-design reviews for new features
```

Create folders as needed. Finding IDs are sequential and never reused (`SEC-001`, …). Update an existing finding instead of creating a new one for the same root cause.

## `findings.md` register

| ID | Title | Severity | Confidence | Status | Area | Updated |
|---|---|---|---|---|---|---|

Status: `Open` · `Fix proposed` · `Fixed (pending review)` · `Verified` · `Accepted` · `Not applicable`. Sort by severity, then ID.

## Finding file

```markdown
# SEC-NNN: <title>

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|

## Summary
One paragraph: what is wrong and why it matters.

## Location
`path:line` (all occurrences).

## Threat scenario
Attacker / preconditions / steps / result / detection.

## Evidence
Short code excerpts (no secrets).

## Reference solution
Recommended fix with code sketch.

## Alternatives considered

## Verification

## Rollout notes

## References
[n] URL — accessed YYYY-MM-DD
```

## Audit summary file

Scope, date, method, categories covered with "no issue found" notes, table of findings touched, top 3 priorities, open questions.

## Style and hand-back

English, factual, no secret values. Finish by returning: number of findings by severity, the top priorities with IDs, and the paths written.

Do not list security findings in `docs/known-issues.md` or any other tracked doc; its Security section only points to `SECURITY.md` and the private register. When a fix is applied, tracked docs may describe the new protective behaviour (rule S1), optionally with the bare `SEC-NNN` id.
