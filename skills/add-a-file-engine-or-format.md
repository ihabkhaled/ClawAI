---
name: add-a-file-engine-or-format
summary: Add a conversion engine, an operation or a file format to the file studio, in the order that keeps the capability matrix, the worker, the verifier, the limits and the 13 locales in step.
task_keywords:
  [
    file engine,
    file format,
    convert worker,
    conversion,
    capability matrix,
    shared-convert,
    output verifier,
    file studio,
    new format,
    convert to,
    ffmpeg,
  ]
applies_to:
  [
    apps/claw-convert-worker,
    packages/shared-types,
    packages/shared-convert,
    packages/shared-output-verify,
    apps/claw-file-service,
    apps/claw-file-generation-service,
    apps/claw-chat-service,
    apps/claw-frontend,
  ]
required_rules:
  [
    73-every-byte-a-user-hands-us-is-scanned-before-use,
    76-business-and-operational-numbers-are-registry-settings,
    69-security-pass-on-every-change,
    20-i18n-and-user-facing-messages,
  ]
required_context: [ai-context-pack]
affected_workspaces:
  [
    packages/shared-types,
    packages/shared-convert,
    packages/shared-output-verify,
    apps/claw-convert-worker,
  ]
required_tests:
  [
    matrix.spec.ts agrees with supports(),
    a real file round trip in the smoke image,
    broken and hostile bytes refused,
    each limit refused with its number,
    the engine switched off answers ENGINE_UNAVAILABLE,
  ]
required_docs:
  [docs/11-runbooks/runbook-convert-worker.md, docs/02-business-product/file-generation-spec.md]
validation_lane: the hooks (git commit, then git push) gate this change for its type — rules/23 gate matrix
---

# Skill: Add a file engine or a file format

The user says "make it X" and gets a real X file, or an honest refusal. What is possible is one table, the **capability
matrix**; a pair that is not in it is refused, and the model never decides. Everything below keeps the code behind the table true.

## First: which case is it?

| You want to                                               | Owner                                  | Steps                                             |
| --------------------------------------------------------- | -------------------------------------- | ------------------------------------------------- |
| Convert or edit a file **the user gave us**               | convert-worker, called by file-service | 1 to 7                                            |
| Write a **new** file from words or data                   | file-generation-service                | 1, 5, 6, 7, 8                                     |
| Read one more archive type into the chat as an attachment | file-service                           | [add-an-archive-format](add-an-archive-format.md) |
| Take bytes through a new button or route                  | the receiving service                  | [add-an-upload-path](add-an-upload-path.md)       |

Prefer a new row on an engine that exists. A new engine is for a new tool or a new kind of work, not for a new format.

Read first: [`shared-types/src/file`](../packages/shared-types/src/file/CLAUDE.md) ·
[`claw-convert-worker`](../apps/claw-convert-worker/CLAUDE.md) (rules for engine owners, licences, how to run real programs) ·
[`shared-convert`](../packages/shared-convert/CLAUDE.md) · [`shared-output-verify`](../packages/shared-output-verify/CLAUDE.md).

## The order

1. **The contract**, in `packages/shared-types/src/file/`. A new format: the value in `file-format.enum.ts`, its family in
   `FILE_FORMAT_FAMILY` and other spellings in `FILE_FORMAT_ALIASES` (`file-format.constants.ts`). A new operation: `file-op.enum.ts`
   and its typed shape in `file-op.types.ts`. A new engine: `file-engine-id.enum.ts`.
2. **The matrix**, in `matrix/<engine>.ts`, built with `workerRows()`. The first match wins across the files in the order of
   `matrix/index.ts`, so put a row that needs an operation before a wide one. List only what you will prove with a real file.
3. **The settings** (rule 76), in `packages/shared-convert/src/settings/<engine>.settings.ts` with `settingBuilders`: an on/off switch and
   every limit you add. A new engine also needs its line in `ENGINE_SETTINGS` and `ENGINE_SWITCHES`. Nothing else: file-service
   hosts these registries and sends the values with each job.
4. **The engine**, in `apps/claw-convert-worker/src/engines/<engine>/`: `create<Name>Engine(values)` returns a `FileEngine` with `id`,
   `supports` and `run`, and `src/engines/index.ts` loads it lazily. Then:
   - start programs only with `runTool`; user text and passwords never go into the arguments;
   - check size, pages, pixels, entries and length **before** decoding everything, and refuse with the limit and the number;
   - answer `ok: true` only after reopening the result; say what was lost with a `FileLossNote`; never a `.txt` instead;
   - set `sources` when a result comes from some of the inputs only, so its origin stays right.
5. **The way in and the check on the way out.** A new input format: the upload list `ALLOWED_MIME_TYPES` and the signature in file-service,
   `FORMAT_BY_MIME` in file-service (`file-transform.constants.ts`) and in chat (`file-turn.constants.ts`), the worker's
   `SNIFFED_FORMATS` when its bytes can be recognised, and the frontend's `upload-mime.constants.ts`. A new output format: a verifier in
   `packages/shared-output-verify/src/` and its line in `OUTPUT_VERIFIERS`. **A format with no verifier is never delivered.**
6. **The words**, 13 locales in the same change: title and description of each setting in
   `apps/claw-frontend/src/lib/i18n/locales/registry-setting-text/`; a new error, reason or loss note in `locales/file-studio/`.
7. **The understanding.** Short requests must reach it ("webp", "صوت بس"): add cases in several languages to `tools/file-cases/`
   (see its README; `cases/` is generated) and run `npm run file-cases`. No chat code should be needed: chat reads the matrix. If you
   add a list of formats to chat, stop, the row in step 2 is missing something.
8. **A new file from words** (no user bytes): the format in `KIND_FORMATS`
   (`apps/claw-file-generation-service/src/modules/file-generation/constants/render-kind.constants.ts`), the Prisma `FileFormat` value with
   a migration, the renderer, and the row in `matrix/create.ts`, `niche.ts`, `visuals.ts` or `project.ts`.

Then the docs: the engine's own `CLAUDE.md`, the switch in the
[runbook](../docs/11-runbooks/runbook-convert-worker.md), the table in the
[product spec](../docs/02-business-product/file-generation-spec.md), and the public page **only** for what is live.

## Prove it

```bash
cd apps/claw-convert-worker
npx vitest run src/engines/<engine> src/engines/__tests__ --maxWorkers=2
```

- `__tests__/matrix.spec.ts` fails when a row and `supports()` disagree; `admin-settings.spec.ts` when a setting is not applied.
- Real programs exist only in the image. Add a real job to `apps/claw-convert-worker/scripts/smoke.mjs`, then build and run the smoke
  script ([commands](../docs/04-backend/service-guide-convert-worker.md#check-it)). It runs with the production memory, so watch the peak.
- Always test: a truncated file, a file with the wrong extension, a decompression bomb, a reference to a local path or an address
  inside the file, a file name with quotes and Arabic letters, and one step over each limit.
- A test that skips on Windows did not run. Say so.

## Traps

- **Never add a program that decodes user bytes to file-service, chat or file-generation because it is easier.** The worker is the container with no
  secrets and no internet; that is its whole purpose ([rule 73](../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md)).
- **An output without its own verifier looks like it works in the unit test and is refused in the product.** The registry is the last gate.
- **More threads are more memory.** Pass `-threads 1` (or a small number) to ffmpeg and tesseract; the cap counts every thread.
- **A new npm package or Debian program needs a licence and a size check** and a rebuilt image. Most needs are already installed.
- **`shared-*` packages are built into images.** Rebuild the packages before you test another workspace against them.
