# Choosing the verification scope

Load when: starting a verification task.

## Inputs

1. The developer's hand-back: what changed and what must be verified.
2. The actual diff: `git status --short` and `git diff` (read-only). Trust the diff over the description. Flag anything changed that the hand-back did not mention.
3. `docs/verification/test-matrix.md`: what is already covered.

## Stage scope vs full flow

| Situation | Scope |
|---|---|
| Small, local change (one service or module, no contract change) | **Stage**: tests for the changed units and their direct callers, plus the regression set below |
| Change to a contract between services (queue payload, RPC pattern, DB schema or migration, Redis key format) | **Flow**: tests on both sides of the contract, plus the e2e flow that crosses it |
| Change to auth, crypto, billing, webhooks or access control | **Stage** plus the related baseline unit tests, plus any e2e flow that touches it |
| New feature or integration (e.g. a new platform) | **Flow**: unit tests for its logic, integration tests for its external API, and its e2e flow added or extended |
| Release / "verify everything" request | **Full**: the whole suite, all levels |

When unsure, choose the larger scope and say why.

## Which levels to run

- **Unit**: always, for the changed logic.
- **Integration**: when the change touches an external API client, HTTP or RPC handlers, the DB, Redis or RabbitMQ.
- **E2E**: when the change touches a flow listed in `baseline.md`, or a cross-service contract.

## Regression set (always, at the end)

Run all unit tests and the baseline critical tests (`baseline.md` §1), even for a stage-scoped run. They are fast and catch collateral damage.

## Output of this step

A short plan at the top of the verification report: the scope, the reason, the test files to add or update, and the commands to run.
