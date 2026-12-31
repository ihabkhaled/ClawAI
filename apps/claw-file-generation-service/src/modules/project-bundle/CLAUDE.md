# Project bundles (S26)

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

Websites and code projects as one ZIP: complete and checked, or nothing. **Nothing is ever installed or run**,
and the file card says so (`chat.fileCard.notes.verified` in claw-frontend).

- **Input:** phase A = a JSON manifest (`schema/project-manifest.schema.ts`); phase B = framed batches
  `<<<CLAW_FILE path>>>` ... `<<<CLAW_END path>>>`. A code fence around a whole file is removed; a broken one re-asks. A `PROJECT` job runs this in a worker (`runProjectBuild`); a refusal stores its `issues` on the job so the chat can ask for those files again.
- **Entry points:** `parseProjectManifest` (refuse an oversized plan before paying for files),
  `runProjectBuild` (worker thread, timeout and heap cap).
- **Failure:** `reason` + `errorCode` + `issues`. `missing`, `unclosed` and `empty` issues are the files to
  re-ask; rounds are bounded by `project.maxGenerationRounds` / `maxRepairRounds` (the writer enforces them).
- **Edit:** pass the earlier, already scanned ZIP as `baseZip`; the manifest lists changed and added files and
  `delete`. Untouched files stay byte-identical; only changes are judged: a broken link, install hook, password line
  or syntax error that the user's ZIP already had is theirs (`contentIssues` gets the old file, links are compared).
- **A file made to slow the checks:** TypeScript's JavaScript pass grows with the square of the statements (56,000 imports
  = 9 s, 2 MB at the admin maximum = 160 s), so the syntax check parses with `createSourceFile` and only a script of up to
  `SCRIPT_FULL_CHECK_MAX_STATEMENTS` statements also goes through `transpileModule`. Lists of problems are appended in
  loops, never `push(...list)` (130,000 broken links overflowed the stack). `__tests__/project-attacks.spec.ts`.
- **Checks:** paths are refused, never renamed; no binaries, lockfiles, secrets, placeholders or install hooks (every script `npm install` runs, `prepare` too);
  JS/TS, JSON, YAML, TOML, HTML, CSS, XML and SVG are parsed (other languages are listed as not checked);
  relative links, imports and run commands must name real files, or files the project's own build makes
  (`build-output.utility.ts`: output flags, bundler config, compiled sources); Node imports must be declared. Python package
  names are not judged.
