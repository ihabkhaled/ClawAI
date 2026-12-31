# Rule 75 — A new service is not done until it runs in production

**Status:** NON-NEGOTIABLE. Owner order 2026-12-06 ("deploy the new service, make sure this is skilled and ruled for future
deployments and new services"). The security-watchdog service had a Dockerfile, a dashboard page and 20 passing test
files for days while no compose file, installer, `.env` rule or deploy ever named it. Nothing failed, because nothing
checked that "built" meant "running".

## Mandatory rules

1. **Wired in the same change.** A new `apps/claw-*` service with a `Dockerfile` appears in `docker/docker-compose.dev.services.yml`
   and `docker/docker-compose.prod.services.yml`; its own datastore in the matching `*.databases.yml`; its variables in
   `.env.example`, both installers and `scripts/prod-required-env.manifest`; its volume in `scripts/claw.sh`. The ordered
   list is [`skills/add-a-new-service.md`](../skills/add-a-new-service.md).
2. **A service that is deliberately not reachable still gets all of that.** "Never exposed" removes the nginx route, not
   the compose entry. It binds no host port and joins the internal network only.
3. **Production host state is checked on the host, not assumed.** Before and after the deploy, on the server: the manifest
   check (`scripts/ensure-prod-env.sh --check`) is clean, the service's database container was started once and is
   healthy, the service container is `healthy`, and the health endpoint answers. Names only are printed; no secret is
   shown. Runbook: [`docs/11-runbooks/add-a-service-to-production.md`](../docs/11-runbooks/add-a-service-to-production.md).
4. **Least privilege for host access.** A service that must read host data gets read-only mounts of exactly those paths. The
   Docker socket, host networking, `privileged` and added capabilities need an ADR that names the risk.
5. **Say what is not live.** A watcher, route or job that is built but has no real input yet is listed in the service guide as
   not live. It is never reported as covered.

## Mechanism

`tools/__tests__/every-service-wired-for-production.test.mjs` fails when an `apps/claw-*` workspace that has a `Dockerfile` is
missing from the dev or prod services compose, or from the production `.env` manifest rules its compose environment needs. A
deliberate exception is listed in that test with its reason.

## Enforcement

- Mechanism: `tools/__tests__/every-service-wired-for-production.test.mjs` - every service is wired for production.
