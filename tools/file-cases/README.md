# File cases

Runs short, multilingual file requests against a classifier and reports **false file creation**
on its own, apart from accuracy.

```bash
node tools/file-cases/run.mjs                        # fallback mode: routing's keyword detector, no model
node tools/file-cases/run.mjs --adapter=never-file   # floor: never starts file work
node tools/file-cases/run.mjs --adapter=my.mjs       # model path: your module exports classify() or load()
node tools/file-cases/run.mjs --predictions=out.jsonl  # model path: score recorded answers
node tools/file-cases/run.mjs --validate             # schema and contradiction check only
node --test "tools/file-cases/__tests__/*.test.mjs"
```

Flags: `--lang=ar`, `--json`, `--gate` (exit 1 on the release bar), `--cases=<dir>`.
Exit 2 means bad input. Without `--gate` the run only reports.

A prediction is `{ id, action, outputFormats?, errorCode?, fileCreated? }`. `action` is one of the
eight `FileAction` values, or `file` / `no_file`. `fileCreated` comes from an end-to-end adapter.
The classifier never sees the expected values.

Release bar (`--gate`): no `answer_only` case starts file work, no file is delivered where none may
exist, and every case is answered.

## Case shape

`id, lang, request, inputKind, inputFormats[], fixture|null, expectedAction, outputFormats[],
mustNot[], expectedError|null` (`deferred` names the slice a refusal waits for). A row expects a file
only with a file action and no `expectedError`. A failure found while working keeps its action and
carries the code; `refuse` is for what is known before work.

`cases/` is generated: fix `overrides.mjs` or `normalise.mjs`, then
`node tools/file-cases/import.mjs <research-cases-dir>`.

## Short messages

`short/short-messages.json` holds messages of one to six words in 40 languages and ways of writing:
`{ "<language>": { "reply": "ar", "rows": [[message, chat, wanted]] } }`. `run.mjs` does not read it; the specs of
routing-service and chat-service do. `wanted` is written before the first run and never changed to fit the code.

`short/short-edits.json` has the same shape: short changes of a file (`ATT1:trim 0-10`, `ATT1:pages 2-5`, `ATT1:rotate 90`,
`ATT1,ATT2:merge`, `FILE1:email`), stored files (`find:`, `delete:`, `pdf:email`) and their look-alikes in chat, in Egyptian,
Franco-Arabic, Levantine, Gulf, mixed Arabic and English, and English.

Not covered: `mustNot` is prose and is not machine checked, and no byte fixtures are included.
