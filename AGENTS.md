# ClawAI — agent router (canonical)

Every agent starts here. This file routes. `CODEX.md`, `GEMINI.md`, `DEEPSEEK.md`, `GLM.md`, `KIMI.md`,
`MISTRAL.md` and `QWEN.md` are generated from it; `CLAUDE.md`, `cursor.md` and
`.cursorrules` add tool-specific notes and point back here
([ADR-170](docs/13-adr/adr-170-agents-md-is-the-canonical-router.md)).

> **Before you finish any change, update every doc it makes stale (rule 63). The hooks will reject it otherwise.**
>
> **Testing is not optional.** Unit tests are one of 15 QA lanes. Walk them all and
> record `docs/qa-evidence/<date>-<slug>.md` before calling anything done — start at
> [`QA-WORKFLOW.md`](QA-WORKFLOW.md) ([rules/60](rules/60-qa-evidence-is-mandatory-and-machine-checked.md)).
> **VERY STRICT:** split test rounds, test all, fix all at once, one push, prod smoke only
> ([rules/48](rules/48-lint-and-test-only-what-changed.md#parallel-test-rounds)).

## Identity

**"Every AI, one workspace."** Positioning:
[product vision](docs/01-executive-context/product-vision.md) ·
flagships: [flagship features](docs/02-business-product/flagship-features.md).
A local-first AI orchestration platform: NestJS services, a Next.js frontend and
shared packages in one npm-workspace monorepo (live counts:
[`.ai/manifests/repository.json`](.ai/manifests/repository.json)). Events flow over
RabbitMQ (`claw.events`); nginx proxies `/api/v1/*`. Map:
[architecture map](context/architecture-map.md).

## Authority (higher wins on conflict)

1. This router and [`rules/00-non-negotiable-rules.md`](rules/00-non-negotiable-rules.md)
2. [`context/architecture-map.md`](context/architecture-map.md) and [`context/stack-and-toolchain.md`](context/stack-and-toolchain.md)
3. Numbered [`rules/`](rules/README.md) → [`skills/`](skills/00-index.md) → `context/` + `memory/`
4. Generated `.ai/manifests/*`
5. Tool notes: `CLAUDE.md`, the generated per-model files, `cursor.md`, `.cursorrules`

## First command, always

First `git pull` (unsaved work: `npm run main:pull`), [23](rules/23-git-commits-hooks-and-release-gates.md).

```bash
npm run knowledge:context -- --task="<what you are doing>"
```

Then read `.ai/local/current-context.md`.
Bootstrap: [`.ai/BOOTSTRAP.md`](.ai/BOOTSTRAP.md).

A prompt pack, plan or brief runs the intake
protocol before any code:
[rules/26](rules/26-prompt-pack-intake-protocol.md) ·
[`execute-prompt-pack`](skills/execute-prompt-pack.md). Policy outranks
the pack; state every deviation.

## Akinator and marketing pages

Each change runs Akinator ([`rules/65`](rules/65-akinator-runs-on-every-change.md), [`skills/akinator/SKILL.md`](skills/akinator/SKILL.md)). A new flagship ships its marketing page ([`rules/66`](rules/66-every-flagship-feature-ships-a-public-marketing-page.md)).

## Landing a change

`npm run affected:list` → `git add <explicit paths>` → `git commit` → `git push`.
Hooks run scoped gates; CI the rest.
Canonical: [`rules/23`](rules/23-git-commits-hooks-and-release-gates.md#landing-a-change)
(gate matrix by change type) ·
[CI pipeline](docs/08-runtime-devops/ci-cd-pipeline.md).

## Absolute prohibitions

Full list: [`rules/00`](rules/00-non-negotiable-rules.md).

- **NEVER** bypass a git hook (`--no-verify` or any equivalent).
- **NEVER** suppress a finding: no `eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `any`, `as unknown as`.
- **NEVER** cross a service database boundary — HTTP or RabbitMQ only.
- **NEVER** put logic in a controller, a DB call outside a repository, or `process.env` outside AppConfig.
- **NEVER** log or expose a secret, token, password or API key.
- **NEVER** add user-facing text without i18n in all 13 locales, or code without a test.
- **NEVER** declare a type/enum/const inline in a logic file ([rules/12](rules/12-types-enums-constants-and-declaration-ownership.md)).
- **NEVER** ship stale docs: same commit; "documented?" is `npm run record` ([rules/63](rules/63-docs-move-with-code.md)).
- **NEVER** change normal chat alone — Compare, Consensus, Escalation, the labs and the judge share it ([rules/59](rules/59-chat-surfaces-are-one-pipeline.md)).
- **NEVER** call a change done on unit tests only ([rules/60](rules/60-qa-evidence-is-mandatory-and-machine-checked.md)) or red security ([rules/69](rules/69-security-pass-on-every-change.md)).
- **NEVER** downgrade a dependency or action ([rules/70](rules/70-dependency-upgrades-only-move-up.md)) or name Node outside `.nvmrc` ([80](rules/80-the-node-version-lives-in-one-place.md)).
- **NEVER** use a user's bytes before ClamAV and the multi-check pipeline cleared them ([rules/73](rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md)).
- **NEVER** type or hand-list a model ([rules/71](rules/71-admins-choose-models-from-the-shared-picker.md)).
- **NEVER** add a tunable-looking constant or env var ([rules/76](rules/76-business-and-operational-numbers-are-registry-settings.md)) or land a mixed batch ([rules/77](rules/77-work-lands-in-small-slices.md)).
- **NEVER** invent a repository fact — derive it from `.ai/manifests/` or the code.
- **NEVER** do a big task or many test rounds alone ([parallel slices](rules/48-lint-and-test-only-what-changed.md#parallel-slices); models: [rules/64](rules/64-subagent-model-selection.md)).

## Where things live

- Rules: [`rules/README.md`](rules/README.md) · skills: [`skills/00-index.md`](skills/00-index.md) · reviewer roles: `agents/`
- Rules and skills per task: [`context/task-router.md`](context/task-router.md)
- Surprising facts: [`context/load-bearing-facts.md`](context/load-bearing-facts.md)
- Delivery checklist: [`rules/05-infra-rules.md`](rules/05-infra-rules.md) · a new service: [`skills/add-a-new-service.md`](skills/add-a-new-service.md)
- ADRs: [ADR index](docs/13-adr/adr-index.md) · runbooks: [runbooks](docs/11-runbooks/README.md)
- Per service: each workspace's `CLAUDE.md` and `AGENTS.md`

## Communication

Headache mode, always on: numbered points, each task and its status;
never chopped; `Blocked: <thing>` when blocked
([rules/29](rules/29-communication-style.md) · [skills/communicate-briefly](skills/communicate-briefly.md)).
Open each chat with the board, resend every 2 min of work: `npm run progress:board`
([rules/79](rules/79-every-progress-answer-shows-the-board.md)).
