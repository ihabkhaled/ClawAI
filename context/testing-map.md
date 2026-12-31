# Testing Map

Ground truth: `.ai/manifests/tests.json` (**<!-- count:specFiles -->6199<!-- /count --> test files** total),
Ground truth: `.ai/manifests/tests.json` (**<!-- count:specFiles -->6199<!-- /count --> test files** total),
`services.json` (`testRunner`/`testFiles` per service).

## Runners

- **Every workspace → vitest** (`vitest run`; backend + shared packages via `unplugin-swc` for decorator metadata). Migrated from Jest on 2026-09-17 (ADR-099). Backend test files are
  `*.spec.ts`, colocated in `__tests__/`.
- **Frontend → vitest** (`vitest run`). `*.test.ts` / `*.spec.ts`.
- **E2E → playwright** (`npm run test:e2e` in the frontend).

- **Platform connections proof kit (2026-12-23).** `apps/claw-plugin-service/src/modules/__tests__/proof-kit` is a fake sign-in
  provider plus a fake MCP server behind the real `SafeEgressManager` (resolver and transport injected, no production switch).
  Integration specs: `__tests__/integration/*.integration.spec.ts`; chat loop per surface: `plugin-surfaces.parity.spec.ts`; browser
  specs: `plugin-connect-and-consent-cards.spec.ts`, `plugin-connections-page.spec.ts`. Skill:
  [connect-a-platform-in-chat](../skills/connect-a-platform-in-chat.md).

## Test-file distribution (from tests.json)

| Workspace                           | Runner | Files |
| ----------------------------------- | ------ | ----- |
| claw-frontend                       | vitest | 211   |
| claw-workspace-service              | vitest | 66    |
| claw-chat-service                   | vitest | 64    |
| claw-routing-service                | vitest | 50    |
| claw-payment-service                | vitest | 76    |
| claw-auth-service                   | vitest | 36    |
| @claw/shared-utilities              | vitest | 23    |
| claw-ollama-service                 | vitest | 17    |
| claw-connector-service              | vitest | 16    |
| claw-llamacpp-service               | vitest | 16    |
| claw-file-service                   | vitest | 15    |
| claw-audit-service                  | vitest | 15    |
| claw-research-service               | vitest | 14    |
| claw-memory-service                 | vitest | 12    |
| claw-agent-service                  | vitest | 9     |
| claw-image-service                  | vitest | 9     |
| claw-file-generation-service        | vitest | 7     |
| claw-server-logs-service            | vitest | 7     |
| claw-client-logs-service            | vitest | 6     |
| claw-health-service                 | vitest | 4     |
| @claw/shared-entitlements           | vitest | 2     |
| @claw/shared-constants              | vitest | 2     |
| @claw/shared-types                  | vitest | 1     |
| @claw/shared-auth / shared-rabbitmq | vitest | 0     |

## Running many test rounds

VERY STRICT: split across 8 to 10 agents, test everything, fix all bugs at once, one push, production smoke only
([rules/48](../rules/48-lint-and-test-only-what-changed.md#parallel-test-rounds),
[skill](../skills/run-parallel-test-rounds.md)).

## Coverage bar

**≥92%** on all four metrics (statements, branches, functions, lines), enforced
via `test.coverage.thresholds` in each `vitest.config.ts`. Ratcheted,
never lowered — if a change drops a service below its threshold, fix the test gap
before merging.

## Test quality rules (`rules/04-testing-rules.md`)

- No `.toBeDefined()`-only assertions — assert behaviour.
- No `xit` / `xdescribe` / `.skip()` (CI rejects).
- Mock at boundaries only (DB, HTTP, RabbitMQ, ClamAV, Ollama) — never mock the
  unit under test.
- DTO fuzz tests for every Zod schema (valid + boundary + invalid + null/empty/
  overflow).
- Manager error-path tests required (every `catch` covered).
- Test files have all lint restrictions OFF; `any` allowed.
- Billing repository tests assert the exact serialized frontend request body;
  owner-token lock tests cover lost ownership; money assertions use integer
  minor units or microUSD; constraints and cross-service contracts are tested
  at their owning boundary.

## The test layers (beyond unit)

Unit tests are the floor. A feature also needs, per `CLAUDE.md` QE lifecycle and
`skills/05-qa-toolkit.md`:

- A **QA script** `qa/test-<feature>.sh` (gitignored) — auth + every endpoint
  (happy + 400/401/403/404/409) + DTO validation + DB verification via
  `docker exec … psql -tAc` + Docker log check (0 `UnhandledPromiseRejection` /
  `FATAL`). 0 failures required. Tracked exceptions (re-included in
  `.gitignore`): `qa/routing-regression/` and `qa/test-multimodal.sh`
  (free vs paid media lanes — [skills/verify-multimodal-routing-live.md](../skills/verify-multimodal-routing-live.md)).
- Manual API testing (curl), manual browser UAT (loading/empty/error/success,
  dark mode, Arabic RTL, mobile 375×812), regression, and cross-service flow
  verification.

## Running tests

```bash
# Per touched folder (the gate lane)
cd apps/claw-<service> && npm test           # vitest run
cd apps/claw-frontend  && npm test           # vitest run
cd apps/claw-frontend  && npm run test:e2e   # playwright

# Coverage
npm run test:cov

# Scope to the diff
npm run affected:test
```

Never run the all-workspace `npm run test` for a scoped change (see
[stack-and-toolchain.md](stack-and-toolchain.md)). Frontend tests may fail on the
host due to rollup native-binary issues on newer Node — run inside Docker if so.

## QA evidence protocol (2026-10-03)

The testing lanes are not optional and are recorded: 15 lanes L01-L15, one record per batch in `docs/qa-evidence/`, validated by `tools/qa/evidence.mjs` and the CI job `qa-evidence`. Read [QA-WORKFLOW.md](../QA-WORKFLOW.md) first, then [rules/60](../rules/60-qa-evidence-is-mandatory-and-machine-checked.md) and [skills/run-the-qa-team.md](../skills/run-the-qa-team.md).

Review when: a test runner, a QA lane or the coverage bar changes.
