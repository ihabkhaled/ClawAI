# Deployment Lessons

Durable lessons about building, shipping, and running the stack (split Docker compose,
`claw.sh`, tsgo toolchain, GPU overlays, hot reload, TLS). See [README](README.md).

---

### A new service is 18 edits, not one — the checklist exists because pieces get missed (2026-07-24)

**What happened.** Adding a service touched far more than its own folder: all split
compose files, nginx, health aggregator, shared-constants port/name, shared-types
events, `.env`/`.env.example`, both installers, CI, i18n, docs, TLS SAN list. Missing
any one produced a runtime failure ("container not found", TLS mismatch, missing port
constant) far from the omission.

**The durable lesson.** In a wired system, a component is defined by its wiring as much
as its code. A half-wired service compiles and then fails in production at the exact
seam you forgot.

**How to apply.** Follow the 18-item infra checklist for every new service/port/
volume/DB. Add DBs to both `*.databases.yml` files, services to both `*.services.yml`
files, in the same commit. Never add a DB to only one compose file.

**Related.** `CLAUDE.md` → MANDATORY Change Checklist / How to Add a New Backend Service.

**Update 2026-10-14.** The list now lives in one skill,
[skills/add-a-new-service.md](../skills/add-a-new-service.md), with a verify command per
item. It was rebuilt from the `plugin-service` rollout, which also showed the item no
earlier list had: the **production `.env`**. The live stack reads `/srv/clawai/.env`,
written before the service existed, and the deploy builds services but never starts
databases or invents secrets, so a new database password, connection string or
encryption key must be declared in `scripts/prod-required-env.manifest` in the same
change (the preflight refuses a rollout without it). A key that encrypts stored rows is
generated once and preserved by the installers: regenerating it orphans every stored
credential.

---

### Only `affected` folders get gated — an all-workspace run is the wrong default (2026-07-24)

**What happened.** Running lint/typecheck/test/build across all 17 services + frontend

- 6 packages for a one-file change costs many CPU-minutes and _false-fails_ in a fresh
  worktree where sibling Prisma clients aren't generated.

**The durable lesson.** Validation scope should equal change scope. An all-workspace
gate on a scoped change is both prohibitively expensive and prone to false negatives
from unbuilt siblings — it punishes correct work.

**How to apply.** Run the four gates only inside each touched folder. Multi-folder
change → gate each touched folder, never the untouched ones. Non-workspace files
(scripts, infra) → cheapest equivalent check (`node --check`, JSON validate). Full
`npm run release:preflight` only at release. See ADR-060.

**Related.** ADR-060 affected-workspace-validation;
[testing/quality-gates](../testing/quality-gates.md).

---

### Rebuild the container fully when shared packages change; restart for source (2026-07-24)

**What happened.** Just restarting (or `--build` alone) after a shared-package change
left stale compiled code, cached layers, and old `node_modules`.

**The durable lesson.** Hot reload covers source under `node --watch`; it does NOT
propagate a rebuilt shared package or a dependency/schema change. Assuming it does
ships stale bytes that look like a mystery bug.

**How to apply.** Source (`src/`) → auto-detected, no restart. Shared package changed →
full stop → rm → rmi → build for every dependent service. Prisma schema / deps →
rebuild. `.env` → restart. Nginx config → restart nginx.

**Related.** `CLAUDE.md` → Docker Container Rebuild Procedure / Hot Reload Matrix.

---

### Determinism across dev/CI/containers requires pinning ambient inputs (2026-07-24)

**What happened.** Locale-sensitive APIs (`localeCompare`) and other host-dependent
behavior produced different results in containers than on dev machines.

**The durable lesson.** Anything that reads ambient host state (locale, timezone,
default charset) is an undeclared environment dependency that will differ somewhere in
the pipeline.

**How to apply.** Pin locale/timezone explicitly where behavior depends on them; use
locale-independent comparison for machine ordering. Base images are glibc
(`node:<.nvmrc>-bookworm-slim`, [rules/80](../rules/80-the-node-version-lives-in-one-place.md)), not Alpine, because tsgo and llama.cpp release binaries are
not musl-compatible — don't "optimize" to Alpine.

**Related.** [known-pitfalls](known-pitfalls.md) (localeCompare); `CLAUDE.md` → build toolchain.

---

### A container with no build step was invisible to the deploy script (2026-09-20)

**What happened.** `scripts/deploy-prod.sh` derives its plan from the production
compose file, then drops every service without a `dockerfile:`
(`compute_plan` and `finalize_plan`). `log-shipper` (Vector) is built from a
published image, so it was never planned, never created and never recreated: a
change to `infra/vector/vector.yaml` deployed **nothing**, silently, with a
green "Deployment successful" on the run. Found while planning the metrics
stack, which would have added two more containers of exactly that shape.

**The durable lesson.** A plan built by filtering for "things we build" is not a
plan for "things we run". Every container in the compose file is a deployable
unit; the ones we do not build are the ones whose config lives in a bind mount,
which is precisely the config a deploy is most likely to be carrying.

**How to apply.**

- An image-only container is planned through `CONFIG_DIR_SERVICES`, which maps
  its config directory to its service name. Add a row when adding such a
  container.
- It is brought up with `--force-recreate`, never restarted: a bind-mounted
  file keeps its old inode across a restart, the same trap as nginx
  ([runbook-nginx-stale-config](../docs/11-runbooks/runbook-nginx-stale-config.md)).
- It is never built, and it is health-verified like any other service.
- Named volumes survive a recreate. Deleting a volume is never something the
  deploy script does.

**Related.** `tools/__tests__/deploy-prod-e2e.sh` (the rehearsal case);
`docs/implementation/observability-plan.md` (why it surfaced).

### Renaming a compose network took production down in a staged deploy (2026-12-11)

**What happened.** A release gave the network key `claw-scrapers` a new real name. The deployer recreates services in
stages, so compose tried to remove the old network while the sidecars of a later stage were still attached. Docker
refused ("has active endpoints"), and every service of that stage stayed stopped. The site answered 502.

**The durable lesson.** In a staged deployment a network in use may be added to, never renamed or removed. Changing its
options is no better: compose 5.8 warns and keeps the old network, so an isolation change silently does not apply.

**How to apply.**

- Add a network under a new key and name. That creates it and touches nothing else.
- `tools/__tests__/compose-networks-are-append-only.test.mjs` pins every production network.
- `node scripts/qa/compose-network-rollout-proof.mjs` replays the rollout and the rollback with real containers, and
  reproduces this outage as its negative control (2026-12-22, compose 5.4.0 and 5.8.1). Compose 5.3.1 does not have the
  fault: the rollout and the rollback pass there too, and only the negative control reports a failure.
- A real rename needs a planned stop of every member.

### A release is deployed by the script of the release before it (2026-12-22)

**What happened.** The file studio release brought its own protection in `scripts/deploy-prod.sh`: a new order and a database step for
the rollback. The deployer copies itself before the checkout moves, so none of it would have run for that very release. A rehearsal
with the old script also showed what was missing: a failed release put the old auth-service back on rows it could not read.

**The durable lesson.** A protection inside the deployer starts one release after it lands.

**How to apply.** Land deployer changes in a push of their own, before the release that needs them. Rehearse a risky release with the
deployed script: `git show <deployed sha>:scripts/deploy-prod.sh >old.sh`, then
`CLAW_NETWORK_REHEARSAL_DEPLOYER=old.sh bash tools/__tests__/deploy-prod-rollback-e2e.sh`.

### A new refusal in the deployer meets the state its own failed rollout left (2026-12-30)

**What happened.** The price floor refuses to roll back to an unlabelled image. The release that first ships the labels is
rolled out by the old deployer, but if it fails, the checkout already holds the new script while the old, unlabelled images
are still running. A strict filter would have left the retry with nothing to go back to.

**How to apply.** Decide the transition from what was recorded as deployed (`.deploy/deployed-sha`), not from which script is
on disk, and rehearse it: scenario 10 of `deploy-prod-rollback-e2e.sh`.

### Changing a base image can remove the health check's program (2026-10-08)

**What happened.** The frontend moved from Alpine to Debian slim, which has no `wget`. Every deployment failed its health check while the app
logged Ready.

**How to apply.** After a base image change, check every program a health check uses. Guard:
`tools/__tests__/dockerfile-healthcheck-binary.test.mjs`.
