# Reporting and hand-back

Load when: finishing a verification run.

## 1. Verification report

Write to `docs/verification/reports/YYYY-MM-DD-<scope-slug>.md`.

**Security fixes (global rule S1):** when the change under test fixes a security finding, write the report to `.private/verification/reports/` instead (gitignored; the repo is public). In tracked files (`failures.md`, `test-matrix.md`, test comments) describe only the protective behaviour being tested, at most with the bare `SEC-NNN` id; no attack scenario, no link into `.private/`.

```markdown
# Verification: <scope>

- **Date / verifier:** YYYY-MM-DD / test-verifier
- **Scope:** stage | flow | full, with the reason
- **Change under test:** developer hand-back summary and changed files
- **Verdict:** PASS | FAIL | PARTIAL (something not run)

## Plan
Levels and test files added or updated.

## Results
| Level | Command | Passed | Failed | Skipped / not run |
|---|---|---|---|---|

## Failures
One line each, with a link to its entry in failures.md.

## Gaps and testability issues
What is still uncovered, and why.

## Changes made by the verifier
Test files, configs, scripts, devDependencies.
```

Paste only trimmed, relevant output. Never include secrets.

## 2. Test matrix

Update `docs/verification/test-matrix.md`. It has one row per baseline item (U1–U10, I1–I6, E1–E2) and per extra flow: test file(s), status (`covered` / `partial` / `missing`), and the last run date and result. Create the file if it is missing.

## 3. On failure (global rule T1)

1. Classify the root cause: code defect, test defect, environment, or spec misunderstanding.
2. **Test defect** → fix the test yourself, rerun, and still record it.
3. **Code defect or spec misunderstanding** → do not touch production code. Write the entry in `docs/verification/failures.md` using the T1 format (task, failed check with trimmed output, what happened, root cause, lesson; leave **Fix** as "pending: <developer agent>").
4. Hand back to the developer agent. The delegation message must contain:
   - the failing test path and command to reproduce it;
   - expected vs actual behaviour;
   - your root-cause hypothesis with `path:line`;
   - the link to the failures.md entry.
5. After the developer's fix, rerun the failing test and the regression set, then fill in **Fix** in the failure record.

## 4. Final hand-back (to the caller)

Give the verdict, the counts per level, the failures with their links, anything not run and why, files you changed, and the report path. Leave everything uncommitted (G1).
