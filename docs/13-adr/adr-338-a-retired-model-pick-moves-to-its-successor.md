# ADR-338: A retired model pick moves to its successor

- Status: Proposed
- Date: 2026-12-30
- Asked by: the owner
- Owner approval of the Kimi to GLM move: 2026-12-30 ([REQ-ROUTE-003](../02-business-product/requirements-register.md))

## Context

Ollama Cloud retires `glm-5.2`, `kimi-k2.7-code`, `kimi-k2.6`, `muse-spark-open` and `deepseek-v4-pro` on 2027-01-07.
Threads, helper roles, chains and policies store those names, and clients (web tabs, coding agent, API) still send them.
Before: a stored retired pick failed, or was answered by an unrelated substitute after repeated refusals.

## Decision

1. One dated table maps each retired name to a successor. From that date chat-service rewrites the name in request
   bodies and in threads it reads; before the date nothing changes. A tool result (`structured`) is passed
   as sent, because its receipt hashes it, and two Compare lanes are never turned into one model twice.
2. Data migrations move stored choices at deploy time. History is not rewritten. Only hosted Ollama entries
   move: DeepSeek's own connector sells models with the same names, and those stay.
3. Defaults and seeds name only live models, enforced by `tools/__tests__/vendor-shutdowns.test.mjs`.
4. The coding agent keeps its own copy, because it refuses a missing pick before any server sees it.
5. Successors are never a higher cost class than what they replace, so no plan loses its model.

## Consequences

- Kimi users pay more per token on `glm-5.4` (input 0.95 to 1.40, output 4.00 to 4.40 USD per million).
- A rename by the provider means a new table row in two repositories and one migration.
- The redirect is code, not an admin setting: it records a fact the provider published, not a number to retune.

## Alternatives

- Database migration only: leaves open tabs, API clients and the coding agent broken.
- Admin-editable alias table: more code and a screen for an event that happens a few times a year.
- Waiting for the model_not_found learning (ADR-151): users get failures first.
