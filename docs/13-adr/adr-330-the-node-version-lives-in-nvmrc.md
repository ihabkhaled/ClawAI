# ADR-330: The Node.js version is written in `.nvmrc` and nowhere else

- Status: Accepted. Replaces the version parts of [ADR-196](adr-196-node-runtime-floor-is-enforced-at-build-and-deploy.md)
  (mutable base tags, the floor list copied into every Dockerfile, `.nvmrc` = `24`)
- Date: 2026-12-24

## Context

The owner ordered one place for the Node.js version, so that an update is one small change.

ADR-196 kept a floor per release line and failed a build below it, but the version itself was still spread out. Every
Dockerfile named a mutable tag (`node:26-bookworm-slim`), the floor list was repeated in each guard line, `.nvmrc` said
`24` while the images ran 26, and scripts and workflows named their own images. CI therefore tested a different major
from production, and a Node security release meant editing many files.

The December 2026 security releases made this urgent. The new floors are 22.24.0, 24.24.0 and 26.15.1
(26.15.1 fixes CVE-2026-143945, a critical memory corruption in `JSON.parse` in 26.x up to 26.15.0).

## Decision

1. **`.nvmrc` holds the exact version** (for example `26.15.1`). It is the only hand-edited place. CI reads it.
2. `node tools/security/node-runtime-floor.mjs --sync` (`npm run node:sync`) writes `docker/node-runtime.yml` from it: one
   service, `node-runtime`, holding only `build.args.NODE_VERSION`. The same command rewrites the Node base lines and the
   guard of every Dockerfile. The compose file is never edited by hand.
3. Every service in the dev and production services compose files that builds one of our Node images takes that argument
   with `extends: { file: node-runtime.yml, service: node-runtime }`.
4. Every Dockerfile declares `ARG NODE_VERSION` with no default and uses `FROM node:${NODE_VERSION}-...`. A missing value
   fails the build. No Dockerfile names a version.
5. A short build guard stays: it fails when the running Node differs from the build argument. The floors live only in
   `tools/security/node-runtime-floor.mjs`, and `--sync` and `--check` refuse a `.nvmrc` below its floor.
6. `npm run node:bump -- x.y.z` writes `.nvmrc` and syncs. `npm run node:check` fails when anything drifted. `--latest`
   fails when a newer security release of the same major exists; the weekly security scan runs it.
7. `docker/node-runtime.yml` is a broad-impact file for the deploy script, so a bump rebuilds every image.
8. A plain `docker build` passes `--build-arg NODE_VERSION=$(cat .nvmrc)`. Scripts, tests and workflows that need a
   `node:` image read `.nvmrc`.
9. A test fails when a tracked Dockerfile, compose file, workflow or script names its own Node version, or a compose
   service builds a Node image without the `extends`.

## Alternatives considered

- **A shared base image built by its own compose service.** Every service would build `FROM` our image. It adds an image to
  build, order and keep fresh, and plain `docker build` callers would need it first. A build argument does the same job.
- **Floating tags (`node:26-bookworm-slim`) with `--pull`.** What we had. It needs no edit for a patch release, but the
  repository cannot say which version ships, two builds can differ, and CI cannot match it.
- **A default on `ARG` in each Dockerfile.** A build would work without compose, but each default is one more copy of the
  version, and a forgotten one would ship an old Node in silence.

## Consequences

- CI now runs the production major (26) instead of 24.
- A Node update is `npm run node:bump`, a commit and a push. It rebuilds every service once.
- A patch release is no longer picked up by itself. The weekly `--latest` check is what tells us.
- Dependabot's Docker entries are removed: it cannot bump a build argument.
- Images are pinned by version, not by digest.
- Third-party images (Firecrawl) ship their own Node and are not covered; see the
  [runbook](../11-runbooks/runbook-node-runtime-floor.md).
- A running container changes only when it is recreated from a rebuilt image.

Rule: [rules/80](../../rules/80-the-node-version-lives-in-one-place.md). Skill:
[bump-the-node-version](../../skills/bump-the-node-version.md).
