# Rule T1 — Tests belong to the verification stage

Applies to: every agent that changes code, and every agent or session that verifies it.

## Roles

Each task has two roles. They can be held by different agents, or by the same session in two separate phases.

| Role | Who | Does |
|---|---|---|
| **Developer** | the agent responsible for the change (the one that implements it) | implements; runs only non-test checks (`npm run lint`, type checks, build) |
| **Verifier** | the `test-verifier` agent (`.claude/agents/test-verifier.md`). If it is not available, the orchestrating session in its verification phase, following the same agent rules | writes, updates and runs tests; decides pass/fail |

The verifier is "the responsible agent" for tests. A developer does not create or run tests during development.

## Flow

```
Development (developer) ──► Verification (verifier, before completion) ──► Done
                                  │ failure
                                  ▼
                 Failure record ──► back to the developer ──► Verification again
```

1. **Development.** The developer implements the change. In the hand-back it states **what must be verified**: behaviour, edge cases, risks, suggested test cases. It does not write `*.spec.ts` / e2e files or run `npm run test*`.
2. **Verification.** Before the task is reported as complete, the verifier writes or updates tests for the change and runs them (plus lint). Tests go next to the code (`*.spec.ts`) or in the locations named in `docs/infrastructure.md`.
3. **On failure.** The verifier does **not** fix production code. It:
   - writes a failure record (format below) in `docs/verification/failures.md`;
   - delegates back to the developer agent with that record as the task description.
4. The developer fixes it. Verification runs again. Repeat until it passes.
5. **Completion.** A task counts as complete only after verification passes. The final hand-back reports the test results honestly, including skipped tests and why.

If the failure is in the test itself (a wrong assumption or a flaky test), the verifier fixes the test and records that too, with cause `test defect`.

## Failure record

Append to `docs/verification/failures.md` (newest first). The goal: anyone reading it later understands what happened and how to avoid it.

```markdown
## YYYY-MM-DD — <short title>

- **Task:** what was being changed
- **Developer / verifier:** agent names
- **Failed check:** test name or command, with the relevant output (trimmed)
- **What happened:** observed vs expected behaviour
- **Root cause:** code defect | test defect | environment | spec misunderstanding, with an explanation
- **Fix:** what the developer changed (files)
- **Lesson:** what to do differently next time (a rule, a pitfall, a doc to update)
```

When a lesson applies broadly, also add it to the relevant module doc or to `docs/known-issues.md`.

## Not covered by this rule

Read-only exploration (reading existing tests to understand behaviour) is allowed for every agent.
