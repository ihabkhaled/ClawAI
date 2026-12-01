# ADR-246: Every production image installs from the lockfile and ships only what it runs

- Status: Accepted (2026-11-30). Built and proved with local image builds; not deployed.
- Reason: owner order 2026-11-30. Production must run the dependency tree that was reviewed and tested, and the
  image scan must pass on real fixes, not ignores.
- QA: [service-builds](../qa-evidence/2026-11-30-service-builds.md).
- Related: [ADR-241](adr-241-dependencies-only-move-up.md) (versions only move up),
  [ADR-196](adr-196-node-runtime-floor-is-enforced-at-build-and-deploy.md) (the Node floor guard in every stage).
- Rule: [rules/72](../../rules/72-production-images-install-from-the-lockfile.md).

## Context

- All 22 backend Dockerfiles ran `npm install --legacy-peer-deps` with no `package-lock.json` in the build context.
  Each deploy resolved a new tree, so production could run versions CI never installed or audited. The frontend
  copied the lock but ran `npm install`, which may rewrite it.
- Two workarounds had grown around that: a second `--no-save` install for the TypeScript 7 Linux binary (the lock
  already records it), and in `live-service` and `plugin-service` `npm install -g npm@latest` plus `npm pack`
  patches that copied library versions into the image by hand.
- Every backend runtime stage copied the whole build tree, development tools included.
- Trivy 0.70.0 (the version CI runs) found 29 fixable HIGH findings in the audit image: 8 in Debian packages older
  than their security update, 6 in libraries bundled inside the base image's npm, and 15 in the Go binary of the
  TypeScript compiler, which the server never runs.

- While this was being built, GHSA-ghv9-86vm-4v8m (CVE-2026-137199, critical, published 2026-12-01) appeared for
  `cross-spawn` 7.0.6. The lockfile puts it in production trees (`argon2` -> `cross-env`, and `prisma` ->
  `@prisma/dev`), so with a fresh database the scan failed on a Prisma image. The lockfile entry moved to 7.1.2,
  inside every dependent's existing range, with the same publisher, dependencies and no install script. A Trivy
  database downloaded before an advisory does not know it: refresh it before trusting a local scan.
- Trivy stops after 5 minutes by default. The research image ships Chromium and did not finish in that time, so
  the CI scan step now has `timeout: 20m`.

## Decision

1. **One shape for a backend image:** `base` -> `manifests` (root manifest, lockfile, `.npmrc`, and the
   `package.json` of this service and the shared packages it builds) -> `deps` (`npm ci`) and `prod-deps`
   (`npm ci --omit=dev`) -> `builder` -> `runner`. Both installs use `--ignore-scripts --include-workspace-root`
   and one `--workspace=` per needed workspace. The frontend uses `npm ci` the same way.
2. **The runner ships production dependencies only:** `node_modules` comes from `prod-deps`, never from the build
   stage. A dependency npm could not hoist is copied from the workspace's own `node_modules` into
   `dist/node_modules`, where Node looks first.
3. **The build proves the runtime tree is complete.** `tools/docker/verify-runtime-imports.mjs` reads the shipped
   JavaScript, lazy `import()` and `require()` included, and fails the build when a package cannot be resolved.
4. **Prisma's engine is downloaded at build time** in `prod-deps` (`--ignore-scripts` skips it), and the
   entrypoint runs `./node_modules/.bin/prisma`.
5. **No image ships npm.** The runner runs `apt-get upgrade` and removes `npm` and `npx`.
6. **Packages are compiled inside the image.** Any host `packages/*/dist` is deleted first, and `.dockerignore`
   now excludes `.env*` from every directory, not only the root.
7. **Every image defaults to a non-root user.** `file-service` and `llamacpp-service` used to end as root. They
   now end `USER nestjs`; production compose sets `user: '0:0'` for those two only, so the entrypoint can repair
   the ownership of an old volume and then drop to `nestjs` with `runuser` before Node starts.
8. **Tests hold the shape:** `tools/__tests__/dockerfile-locked-install.test.mjs`.

## Alternatives rejected

- **A Trivy ignore file.** The findings were real code in the image.
- **Patching single libraries in the image** (what two services did). It is another install outside the lock, and
  it needs a new patch for every next advisory.
- **One shared dependency stage with the whole lockfile.** It caches well, but every image would carry the
  frontend's and every other service's dependencies.
- **Keeping the full tree and deleting the compiler binary.** It removes the 15 findings of today and keeps
  every other development tool.
- **An init container for volume ownership.** More moving parts in the deploy for the same effect.

## Consequences

- A `package.json` change without the matching lockfile change now fails the image build. A tools test says so first.
- A package that only a development dependency brought in is no longer in the image. Declare it in
  `dependencies` of the workspace that imports it; the build check names it.
- Inside a production container there is no `npm` or `npx`. Use `./node_modules/.bin/prisma` from `/app`.
- In production compose, `file-service` and `llamacpp-service` still start as root for the ownership repair, as
  before. What changed is the image default.
- A shared package must declare what its source imports, types included, because an image installs only the
  workspaces it builds. The first frontend build showed it: `shared-types` imports a type from `express` and had
  relied on `shared-auth` bringing `@types/express`. It now declares it.
- `npm ci` runs twice per service. A BuildKit cache mount (`id=claw-npm`) shares downloaded packages between all
  stages and services.
- The release workflow bumps `package.json` versions but not the lockfile's workspace versions. `npm ci` accepts
  that today (every image here was built that way). Third-party pins are not affected.
- `Dockerfile.dev` files are unchanged. They are not shipped.
