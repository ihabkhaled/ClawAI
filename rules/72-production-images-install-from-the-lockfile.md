# 72 — Production images install from the lockfile and ship only what they run

**Status:** active (2026-11-30) · **Owner:** platform ·
**Test:** `node --test tools/__tests__/dockerfile-locked-install.test.mjs` ·
**Decision:** [ADR-246](../docs/13-adr/adr-246-production-images-install-from-the-lockfile.md) ·
**Extends:** [rules/70](70-dependency-upgrades-only-move-up.md), [rules/69](69-security-pass-on-every-change.md),
[rules/05](05-infra-rules.md)

## Purpose

Until 2026-11-30 the service images ran `npm install` without the lockfile. Production resolved its own
dependency tree on every deploy, and two images patched libraries by hand. The runtime image also carried npm,
the compiler and the test tools, and failed the image scan because of them.

## Applies to

Every production `apps/*/Dockerfile`. `Dockerfile.dev` is not shipped and is out of scope.

## Mandatory rules

1. **Install with `npm ci` only,** after `package-lock.json` was copied. No `npm install`, `npm pack`,
   `npm update`, `--legacy-peer-deps`, `--no-save`, and no `npx` without `--no-install`.
2. **Select workspaces:** `--ignore-scripts --include-workspace-root`, this app, and exactly the shared packages
   the image builds. Copy each one's `package.json` into the `manifests` stage.
3. **A backend runner takes `node_modules` from `prod-deps`** (`npm ci --omit=dev`), plus that stage's nested
   workspace dependencies. Never from `builder` or `deps`.
4. **Keep the runtime import check.** It is what proves rule 3 did not drop a package. A missing package is
   fixed by declaring it in `dependencies`, never by weakening the check or copying the build tree.
5. **A Prisma service downloads its engine in `prod-deps`** and calls `./node_modules/.bin/prisma7`.
6. **The runner runs `apt-get upgrade` and removes `npm` and `npx`.** Nothing at runtime may need them.
7. **The last `USER` is not root.** Only `file-service` and `llamacpp-service` are started with `user: '0:0'` in
   production compose, for an entrypoint that repairs a volume and then drops to `nestjs`.
8. **An image scan finding is fixed at its root:** update the base or the package (upward only, through the
   lockfile or an `overrides` entry), or stop shipping what is not run. No ignore entry for a real finding and no
   library copied into an image by hand.

## Verify

```bash
node --test tools/__tests__/dockerfile-*.test.mjs tools/__tests__/verify-runtime-imports.test.mjs
docker build --build-arg NODE_VERSION="$(cat .nvmrc)" -f apps/claw-<name>/Dockerfile -t scan-me .     # from the repository root
trivy image --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 scan-me
trivy config --severity HIGH,CRITICAL --exit-code 1 apps/claw-<name>/Dockerfile
```

CI runs the last two (job `image-scan`, Trivy action pinned by commit) for every changed production Dockerfile.
A local build proves only that the image builds: also start it, with throw-away settings, and see `/health`.

## Enforcement

- Mechanism: `tools/__tests__/dockerfile-locked-install.test.mjs` - images install from the lockfile.
