# Build System & TypeScript Toolchain (TypeScript 7)

> **Audience:** any engineer or AI agent who needs to build, run, typecheck, or
> debug a service. This is the canonical reference for how ClawAI compiles.

ClawAI does **not** use `nest build` to compile services. It compiles with
**TypeScript 7** — the Go-native TypeScript compiler, installed at the root as
the **`typescript7`** alias (`"typescript7": "npm:typescript@7.x"`) and invoked
through [`tools/typescript/run-ts7.mjs`](../../tools/typescript/run-ts7.mjs) —
plus **`tsc-alias`** to rewrite path aliases after compilation. This applies to
**all <!-- count:services -->23<!-- /count --> backend services AND all
<!-- count:sharedPackages -->10<!-- /count --> shared packages**. The frontend

(`claw-frontend`) typechecks with TypeScript 7 (`apps/claw-frontend/scripts/typecheck-ts7.mjs`) and
bundles/tests with Next.js + Vitest.

You never call the compiler directly: `npm run build` / `npm run typecheck` in a
workspace wrap it, and the git hooks run them for you
([rules/23](../../rules/23-git-commits-hooks-and-release-gates.md#gate-matrix-by-change-type)).

---

## 1. Why TypeScript 7

- **Speed.** TypeScript 7 is the native (Go) port of the TypeScript compiler;
  build and typecheck are dramatically faster than the JavaScript `tsc` 6.x on
  this monorepo.
- **One compiler everywhere.** Services and shared packages share the same
  toolchain, so behaviour is consistent across CI, Docker, and local dev.

TypeScript 7 is stricter about module resolution than the old `tsc` setup (see
[§7 Gotchas](#7-gotchas--troubleshooting)).

---

## 2. How `typescript` resolves

Two TypeScript versions coexist on purpose:

```jsonc
// root package.json devDependencies
"typescript": "6.0.3",                  // the JS API, for the typescript-eslint rule library (loaded by Oxlint plugins) and other tooling
"typescript7": "npm:typescript@7.1.2",  // the compiler every build and typecheck runs
```

- **`typescript7`** is what compiles. `tools/typescript/run-ts7.mjs` resolves
  `typescript7/package.json` and runs its `bin/tsc` with the arguments it was
  given, so a workspace script reads
  `node ../../tools/typescript/run-ts7.mjs -p tsconfig.build.json`.
- **`typescript` 6.x** stays for tools that import the TypeScript JS API
  (the typescript-eslint rule library loaded by Oxlint plugins, editors; its peer range caps at <6.1). Each workspace also pins it as a
  devDependency next to `tsc-alias`.
- CI's setup job checks the compiler with
  `node tools/typescript/run-ts7.mjs --version` before anything else runs.

---

## 3. After the compiler: aliases (why a second step)

The compiler emits `.ts` → `.js` but does **not** rewrite path aliases. After it
runs, `dist/` still contains imports of `@app/...` / `@common/...` / `@modules/...`.
`tools/typescript/build.mjs` runs the native compiler and then, in the same process,
`finish-build.mjs`: it rewrites the
`paths` aliases of `tsconfig.build.json` to relative paths and adds the `.js`
extensions ESM needs, so `node dist/main.js` resolves with no runtime path-mapping
loader. Its output is byte-identical to `tsc-alias -f`, which remains the fallback for a
tsconfig shape the in-process step does not support. The Prisma 8 client is TypeScript plus
`contract.json`, so the compiler emits it and nothing is copied.

Images copy `prisma/`, never `deprecated-prisma7-migrations/`: that folder is reference only ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

---

## 4. Per-workspace npm scripts

Backend services (`apps/claw-auth-service/package.json` is representative):

| Script      | Command                                                                                                                                  |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `dev`       | `nodemon --legacy-watch --polling-interval 2000 --watch src --ext ts,json --delay 1500ms --signal SIGTERM ../../tools/dev/serve-dev.mjs` |
| `build`     | `node ../../tools/typescript/build.mjs -p tsconfig.build.json`                                                                           |
| `typecheck` | `node ../../tools/typescript/run-ts7.mjs --noEmit --incremental --tsBuildInfoFile node_modules/.cache/tsc/typecheck.tsbuildinfo`         |
| `start`     | `node dist/main.js`                                                                                                                      |

`dev` watches `src/` and, on every change, rebuilds and restarts node:
`tools/dev/serve-dev.mjs` builds and then serves in the process nodemon forked, so exactly
one server process exists
([why](hot-reload-matrix.md#why-an-old-node-kept-answering-after-an-edit-eaddrinuse-fixed-2026-11-30)).
The 1500ms nodemon delay debounces bursts of saves.

Polling (`--legacy-watch`) is required: on Docker Desktop for Windows, file events
from a bind-mounted host folder never reach the container (checked with
`inotifywait`, 2026-11-22). `--polling-interval 2000` is load-bearing. Without it
nodemon checks every file each 100 ms, and ~7,000 files across all backend services
saturated Docker's file share: reading the frontend `src` took 147 s instead of
9 s. Tailwind could not finish `globals.css` within Turbopack's loader deadline,
so the dev frontend answered every page with a 500 (`postcss ... deadline has
elapsed`). `tools/__tests__/docker-dev-watch.test.mjs` pins the flag. If that
500 shows up again, clear the cached failure with
`docker exec claw-frontend sh -c 'rm -rf /app/apps/claw-frontend/.next/*'` and
restart the container. Turbopack otherwise keeps serving the old error.

The dev frontend polls the same way. `next.config.mjs` sets
`watchOptions.pollIntervalMs: 2000` only when `WATCHPACK_POLLING=true`, which only the dev
compose sets. Without it, Turbopack missed edits to existing files until a restart. The
config file is baked into the dev image, so changing it needs
`./scripts/claw.sh --dev service:rebuild frontend`.

In `next dev`, Turbopack runs Tailwind on `globals.css` without a file path, so a
relative `@import` in that file resolves from the app root. It fails with
`Can't resolve '../styles/animations.css'` and shows a build-error overlay on
every page; production builds are fine. Keep plain CSS out of `globals.css`
imports: `app/layout.tsx` imports `@/styles/animations.css` directly. Package
imports such as `highlight.js/styles/github.css` and `tailwindcss` still work.

**Shared packages** (`packages/*`):

| Script      | Command                                                                                                                          |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `build`     | `node ../../tools/typescript/build.mjs -p tsconfig.build.json`                                                                   |
| `typecheck` | `node ../../tools/typescript/run-ts7.mjs --noEmit --incremental --tsBuildInfoFile node_modules/.cache/tsc/typecheck.tsbuildinfo` |
| `lint`      | `oxlint --type-aware src/`                                                                                                       |
| `test`      | `vitest run` (an empty suite fails)                                                                                              |

**Frontend production build** (`claw-frontend`): `npm run build` runs
`apps/claw-frontend/scripts/clear-build-output.mjs`, then `next build --webpack`. Production stays on webpack: Turbopack was
tried and reverted on 2026-10-27 because it could not resolve the Google font loader in CI
([admin-model-billing-and-exposure.md](../05-frontend/admin-model-billing-and-exposure.md)).

- `clear-build-output.mjs` removes everything in `.next` **except `.next/cache`**. That folder is webpack's
  persistent cache (about 1.9 GB after one build, 2.1 GB after a few edits), keyed by the content of
  every input, so it only saves work and cannot ship a stale page. The old `clear-cache` removed it too,
  so every build paid a cold compile.
- `npm run clear-cache` (used by `dev`) still removes the whole `.next`. To force a cold build, run it first.
- Measured on 5 CPUs, 3 interleaved rounds, median CPU time: cold 206 s, same source with cache 120 s,
  after a small edit 120 s. A cache that survives a fresh checkout (every file gets a new modification
  time) is just as fast, and every warm result matched a cold build of the same inputs (same 244 routes
  with the same static/dynamic marks, same 4,250 files, same JS and CSS bytes; after a source,
  `NEXT_PUBLIC_*`, `next.config.mjs`, `globals.css` or Tailwind config edit as well). What differs
  between any two builds, cold or warm, is only the per-build keys Next.js writes (server action encryption
  key and preview-mode keys, which live in `.next/cache/.rscinfo` and `.previewinfo`, so a kept cache also
  keeps them for up to 14 days), the `trace` timing logs, and the order of keys and chunk lists in some manifests.
- The cache compresses to about 140 MB with zstd (1.9 GB raw), so it is cheap to carry. It is not yet persisted
  between CI runs or Docker image builds, so those still start cold.

---

## 5. tsconfig layout

Each workspace has two configs:

- **`tsconfig.json`** — the editor/typecheck config. Key options: `module: Node16`,
  `moduleResolution: Node16`, `strict`, `paths` (`@app/*`, `@common/*`,
  `@modules/*`, `@infrastructure/*`), `types: ["node"]` (Vitest globals come from `src/vitest-globals.d.ts`). **No `baseUrl`,
  no `moduleResolution: node`, no `ignoreDeprecations`** — TypeScript 7 rejects those.
- **`tsconfig.build.json`** — extends `tsconfig.json`, sets `sourceMap: false`,
  and excludes specs: `["node_modules", "dist", "test", "**/*.spec.ts", "**/*.e2e-spec.ts", "**/__tests__/**"]`.
  `build`/`dev` use this; `typecheck` uses `tsconfig.json` (so specs are
  typechecked too).

---

## 6. Docker & CI

### Docker

All images use **`node:<.nvmrc>-bookworm-slim`** (Debian/glibc), **never Alpine** (only the frontend dev image is):
the native compiler and llama.cpp release binaries are glibc-linked and will not
run on musl. Dev `Dockerfile.dev` installs deps at the **workspace root**
(`npm install --ignore-scripts`), builds each shared package the service uses
with `RUN cd packages/<pkg> && npm run build`, runs `npm run prisma:generate`, then the
entrypoint runs migrations and `npm run dev`. Prod backend Dockerfiles are
multi-stage (base → manifests → deps and prod-deps → builder → runner): both
installs are `npm ci` from `package-lock.json`, the builder runs `npm run build`,
and the runner copies `dist/` plus the **production-only** `node_modules` and runs
`node dist/main.js` (or a Prisma-aware entrypoint). No image ships npm. See
[docker-guide.md](docker-guide.md#production-images-adr-246).

To see that a built production image really starts, run `npm run qa:start-image -- <service>`: it uses throwaway data
stores and no running stack ([rule 44](../../rules/44-live-verification-before-done.md), section 7).

### CI (`.github/workflows/ci.yml`)

A **setup** job installs once (`npm ci --ignore-scripts`, cached), verifies the
compiler (`node tools/typescript/run-ts7.mjs --version`), builds the shared
packages in dependency order (`node tools/affected/index.mjs shared-build` — the
order is derived from each `package.json`, never hard-coded), emits every
Prisma contract and client (`npm run prisma:generate`), and uploads `packages/*/dist` + `apps/*/src/generated` as an
artifact. The lint, typecheck, test and build jobs
run over the **affected** matrix only and restore that artifact through
`.github/actions/prepare`. Job by job:
[ci-cd-pipeline.md](ci-cd-pipeline.md).

---

### Node.js version and security floor (ADR-330, ADR-196)

`.nvmrc` holds the exact Node version and is the only hand-edited place. `npm run node:sync` writes
`docker/node-runtime.yml` from it, compose services take it with `extends`, and every Dockerfile builds
`FROM node:${NODE_VERSION}-...` with a guard that fails when the running Node differs. The security floors live in
`tools/security/node-runtime-floor.mjs` (now 22.24.0, 24.24.0, 26.15.1); root `package.json` `engines` is the same
range. To update, `npm run node:bump -- x.y.z`
([runbook-node-runtime-floor](../11-runbooks/runbook-node-runtime-floor.md)).

## 7. Gotchas & troubleshooting

| Symptom                                                                                           | Cause / fix                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Cannot find module '@claw/shared-<x>'` while building a service image                            | Declare the workspace in the service `package.json`, then build it in both `Dockerfile` and `Dockerfile.dev`. `tools/__tests__/dockerfile-shared-package-completeness.test.mjs` checks declared packages against both image recipes.                                                                                                                                                                                                                                                                                                                                                                                                           |
| `TS5108: option 'node' … deprecated` or errors on `baseUrl`                                       | Old tsconfig. TypeScript 7 requires `moduleResolution: Node16`/`nodenext`, relative `paths`, no `baseUrl`, no `ignoreDeprecations`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `Cannot find module '../x'` on a **dynamic** `await import('../x')`                               | Node16 needs an explicit `.js` extension for dynamic relative imports — or convert to a static import.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Third-party lib's named exports "do not exist" under Node16                                       | The lib publishes extensionless `export *` chains (e.g. **docx**) that Node16 can't traverse. Load it via dynamic `import()` through an `unknown` boundary + a local typed interface, or pin a Node16-friendly version. **pdf-parse v2** is a class API (`new PDFParse({data}).getText()`), not the v1 function.                                                                                                                                                                                                                                                                                                                               |
| `Cannot find module 'typescript7/package.json'`                                                   | Dependencies are not installed at the root — `typescript7` is a root devDependency. Run `npm ci` at the repository root; CI's setup job checks it with `node tools/typescript/run-ts7.mjs --version`.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `Cannot find module '@claw/<pkg>'` in CI                                                          | The service does not declare the package in its `package.json`, so it is missing from the shared-build order (`node tools/affected/index.mjs shared-build`) and from the CI build artifact.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `npm ci`: "Missing X from lock file" on Linux                                                     | A cross-platform optional binary was stripped. Ensure `.npmrc` has `include=optional` and regenerate the lockfile.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Decorator metadata error (`TS1272`)                                                               | `isolatedModules: true` + `emitDecoratorMetadata` conflict. Use `isolatedModules: false` (services already do).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `<lib>.<fn> is not a function` at runtime, for a library imported as `import * as x from '<lib>'` | Every workspace is `"type": "module"`. Under real ESM a CommonJS package's namespace holds only what `cjs-module-lexer` could statically detect; the real `module.exports` sits on `.default`. It is per-package: `argon2` exposes everything, `jsonwebtoken` exposes `decode` alone, so `jwt.verify` was `undefined` and 401'd every request in prod on 2026-09-02. Use a **default** import (`import jwt from 'jsonwebtoken'`). Unit tests do **not** catch this (ts-jest used to transpile specs to CommonJS; Vitest's default `deps.interopDefault` can likewise mask it) — `tools/__tests__/esm-namespace-import-bindings.test.mjs` does. |
| `SyntaxError: The requested module '<lib>' does not provide an export named 'X'` at boot          | A named import of a CommonJS export that `cjs-module-lexer` did not detect. Per-NAME, not per-package: mongoose re-exports `Model` and `Schema` but not `Connection`. Use `import type { X }` when it is only a type. What usually keeps the import alive at all is a constructor parameter typed with it — `emitDecoratorMetadata` writes the class into `design:paramtypes`, so a file that looks type-only still emits a runtime import. Guarded by `tools/__tests__/esm-namespace-import-bindings.test.mjs`. Took three Mongo services down, 2026-09-02.                                                                                   |
| `SyntaxError: The requested module '<lib>' does not provide an export named 'default'` at boot    | The package is pure ESM with named exports only, so `import x from '<lib>'` fails at link time. web-push 4.0.0 (Dependabot batch) did this and auth-service crash-looped the v1.239.0 deploy, 2026-11-23. Use `import * as x from '<lib>'` or named imports. A spec that mocks `{ default: … }` hides it; `tools/__tests__/esm-namespace-import-bindings.test.mjs` catches it.                                                                                                                                                                                                                                                                 |
| `ReferenceError: Cannot access 'X' before initialization` at boot                                 | A circular import. CommonJS tolerated it (a partially filled `exports` object); ESM leaves the binding in a temporal dead zone. `forwardRef(() => X)` is a lazy closure and is NOT the cause — the eager read is the `design:paramtypes` metadata for a constructor parameter typed as the class. Type that parameter with an interface from `types/` so the metadata emits `Object`. See rule 13 §8. file-service, 2026-09-02.                                                                                                                                                                                                                |
| `ERR_MODULE_NOT_FOUND …/packages/shared-<x>/dist/<file>` (no `.js`) in a **dev** container only   | The image copied the host's stale `packages/shared-<x>/dist` (emitted before `tsc-alias -f` added `.js` extensions) because that service's `Dockerfile.dev` never builds `shared-<x>`. Add the `RUN cd packages/shared-<x> && npm run build` line to BOTH Dockerfiles; `tools/__tests__/dockerfile-shared-package-completeness.test.mjs` enforces it. See [docker-guide.md](docker-guide.md#err_module_not_found-for-packagesshared-distfile-no-js-extension).                                                                                                                                                                                 |
| `ReferenceError: __dirname is not defined in ES module scope` at boot                             | Every service `package.json` is `"type": "module"` (since the NestJS 12 upgrade), so `dist/*.js` is ESM and CommonJS globals (`__dirname`, `__filename`, `require`) do not exist. Use `import.meta.dirname` / `import.meta.filename`. Do **not** register `tsconfig-paths` at runtime — aliases are already rewritten by `tsc-alias -f` at build time, and `tsconfig-paths` only hooks CommonJS `require` anyway. chat-service crash-looped the 2026-09-02 prod rollout on exactly this; its Oxlint config now bans both globals via `no-restricted-globals`.                                                                                  |

---

## See also

- [docker-guide.md](docker-guide.md) — container lifecycle, `claw.sh`
- [ci-cd-pipeline.md](ci-cd-pipeline.md) — full CI pipeline
- [../04-backend/shared-packages.md](../04-backend/shared-packages.md) — the shared packages
- [port-service-map.md](port-service-map.md) — service ↔ port ↔ database map

## Root scripts and dependency overrides (2026-10-31)

- `npm run security:fix` runs `tools/security/audit-fix.mjs`: it pins the patched release of any production dependency flagged by `npm audit`, resolves it again with `npm update --package-lock-only`, checks that the new lockfile still holds every package it names, re-audits, and rolls back on failure. Pre-commit and a daily workflow call it (ADR-202).
- Root `overrides` pin transitive packages that carry an advisory (for example `ip-address` ^10.7.5, pulled in by `geoip-country`, and `follow-redirects`). Remove an override once the parent package ships the fix.
- 2026-12-05: the `minimatch` override now needs at least 11.0.10 (Dependabot alert #177, development only).
- 2026-12-30: the floor moved to 11.0.25 (GHSA-p9q2-3w37-w9wr), and the lockfile refresh took `tar` past GHSA-h4px-73qx-fmc4. `tar` has no override; the lockfile holds the patched release.
- `geoip-country` (apps/claw-auth-service) is the offline country lookup for the admin Users page (ADR-200): 8 MB, pure JavaScript, no install script.
