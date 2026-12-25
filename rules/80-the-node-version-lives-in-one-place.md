# 80 — The Node.js version lives in one place

## Purpose

One Node.js version for development, CI and production, changed in one place. A security release must be one command, not
a search through many files ([ADR-330](../docs/13-adr/adr-330-the-node-version-lives-in-nvmrc.md)).

## Applies to

`.nvmrc`, every `Dockerfile*`, every file in `docker/`, `.github/workflows/`, `scripts/` and any tool or test that starts a
`node:` image, and every other script or configuration file that could pick a Node version.

## Mandatory rules

1. `.nvmrc` holds the exact version (`major.minor.patch`). It is the only hand-edited place.
2. Change it with `npm run node:bump -- x.y.z`, which also rewrites `docker/node-runtime.yml`. Never edit that file.
3. A Dockerfile declares `ARG NODE_VERSION` with no default, uses `FROM node:${NODE_VERSION}-...` and keeps the guard line.
4. A compose service that builds a Node image has `extends: { file: node-runtime.yml, service: node-runtime }`.
5. A plain `docker build` passes `--build-arg NODE_VERSION=$(cat .nvmrc)`; a script or workflow that names a `node:` image
   reads `.nvmrc`.
6. The security floors live only in `tools/security/node-runtime-floor.mjs`. A floor only moves up.

## Prohibited patterns

- A Node version written in a Dockerfile, compose file, workflow, script or configuration file, including a version
  manager command such as `nvm install <number>`.
- A default value on `ARG NODE_VERSION`.
- Lowering a floor, or removing the guard, to make a build pass.

## Enforcement

`tools/__tests__/node-runtime-floor.test.mjs` (tools tests and CI) and `npm run node:check`. The weekly
`security-scan.yml` run checks for a newer security release of the same major. A change of `.nvmrc` or
`docker/node-runtime.yml` makes CI's `image-scan` job build and scan every production image
(`changedDockerfiles` in `tools/affected/index.mjs`), so the server is never the first to build one. The version
guard does not read documentation, tests or `src/`.

## Related

Skill: [bump-the-node-version](../skills/bump-the-node-version.md). Runbook:
[runbook-node-runtime-floor](../docs/11-runbooks/runbook-node-runtime-floor.md).

## Definition of done

`npm run node:check` passes, and after the deploy the running containers report the version in `.nvmrc`.
