# shared-convert

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

Everything a service needs to call the convert worker, and the worker needs to answer. No I/O except
`sendJob`. Used by claw-file-service (the only caller) and claw-convert-worker.

- **Settings** (`src/settings/`): every `convert.*` and `office-edit.*` setting (rules/76). The host registers
  them once: `combineRegistries(ownRegistry, ...CONVERT_REGISTRIES)`. A new engine adds its file, a line in
  `ENGINE_SETTINGS` and `ENGINE_SWITCHES`, and its texts in 13 locales.
- **Calling**: `prepareJob(request, settingsReader)` refuses what is switched off or too big and builds the
  header; `sendJob({ baseUrl, header, inputPaths, outputDir, signal })` sends the bytes and writes the outputs
  as `<index>.<format>`. Every failure is an error code; it rejects only on the caller's own abort.
  `turnedAway` on a refusal: the worker never took the job (full, or no connection). Never set once it was connected otherwise.
  Every job has a connection of its own, and the worker reads the whole body before it answers, a refusal too:
  a kept or cut connection turned another job's refusal into "engine unavailable".
- **Before and after** (the host's duty, rules/73): owner check and scan the inputs; verify
  (`@claw/shared-output-verify`) and scan the outputs, then store them with `inheritProvenance` of the inputs
  in `output.sources` (absent = all of them).
- **Protocol** (`src/protocol/`): `[uint32 header length][JSON header][file bytes]...` both ways. The header
  carries format, size, label name, ops, limits, queue, engine settings, locale and `secrets` (passwords: never
  log a header). The caller validates the reply too: the worker decodes hostile files.
- **OCR**: `reply.info.ocr` says how sure the reading is; show it.
- **Drawn and joined video** (`src/motion`, `src/assemble`, `src/settings/{motion,assemble}.settings.ts`): `motionSpecSchema` and `assembleSpecSchema` are the checked
  forms; `normaliseMotionSpec` repairs a model's storyboard. **One list** of shapes, heights, frame rates, styles, scene kinds and moves
  (`MOTION_*` in `motion/motion.constants.ts`), shared by the schema, the drawer and the joiner. `FileEngineId.MOTION` and `ASSEMBLE` are
  `isHeavyEngine`: their own queue (`convert.heavy.concurrency`), and their job limits come from `convert.heavy.*` (`jobLimitsFor`), including
  `heavyMaxInputFiles` for `prepareJob`. Their switches are `convert.motion.enabled` and `convert.assemble.enabled`. The matrix rows are
  `explicit` (`packages/shared-types/src/file/matrix/compose.ts`): only file-service's compose route asks for them.
  A scene's optional `icon` is one emoji (`MOTION_ICON_PATTERN`): anything else is dropped, never a reason to refuse the board.
