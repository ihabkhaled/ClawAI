---
name: run-the-file-studio-stack
summary: Test a change of the file studio on a throwaway copy of the real chain (worker, file, file-generation, chat, routing, auth, scanner) with scripted models, and know what that does and does not prove.
task_keywords:
  [
    file studio,
    file stack,
    stack.mjs,
    convert worker test,
    run-worker-cases,
    worker smoke,
    file cases,
    fstudio,
    files from chat test,
  ]
applies_to:
  [
    apps/claw-convert-worker,
    apps/claw-file-service,
    apps/claw-file-generation-service,
    apps/claw-chat-service,
    apps/claw-routing-service,
    scripts/qa/file-studio,
    tools/file-cases,
  ]
required_rules:
  [
    60-qa-evidence-is-mandatory-and-machine-checked,
    44-live-verification-before-done,
    34-gate-economy-and-machine-resources,
  ]
required_context: [ai-context-pack]
affected_workspaces: [apps/claw-convert-worker, apps/claw-file-service, apps/claw-chat-service]
required_tests:
  [
    the worker cases of the engine you changed,
    the smoke script on the final image,
    one real chat request through the stack,
  ]
required_docs: [scripts/qa/file-studio/stack/README.md, docs/11-runbooks/runbook-convert-worker.md]
validation_lane: the hooks (git commit, then git push) gate this change for its type — rules/23 gate matrix
---

# Skill: Run the file studio test stack

**Use when** a change touches the convert worker, the file turn in chat, file-service's transform route, the capability
matrix or a file format, and a unit test is not enough proof. **Local only**: never point any of it at claw-ai.co.

Everything is in [`scripts/qa/file-studio/`](../scripts/qa/file-studio/stack/README.md). That README is the manual; this page
is when to use which part.

## Four levels, cheapest first

| Level        | What runs                                                          | Command                                                                            | Proves                                                       |
| ------------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Unit tests   | Your own folder, no program                                        | `npx vitest run <folder> --maxWorkers=2 --coverage.enabled=false`                  | Logic. Real programs are not there                           |
| Worker cases | One throwaway worker container with the production limits          | `node scripts/qa/file-studio/run-worker-cases.mjs <family> --image <worker image>` | An engine with real ffmpeg, qpdf, tesseract, LibreOffice     |
| Smoke        | Every engine once, no network                                      | `bash scripts/qa/convert-worker-smoke.sh <worker image>` (CI runs it too)          | The image and its limits                                     |
| The stack    | Eleven containers from this tree: the whole chain, scripted models | `node scripts/qa/file-studio/stack/stack.mjs up`, then `chat.mjs`, `transform.mjs` | A request goes from a chat message to a stored, checked file |

A family is a file in `scripts/qa/file-studio/cases/` (`pdf`, `images`, `audio`, `video`, `data`, `archives`, `office-edit` and so
on). Its `*.inspect.mjs` opens the outputs again with other programs, so the file is judged by something that is not our own code.

## Rules of the road

1. **Heavy commands** (image builds, the stack, big suites) go through the machine's queue for heavy work, one at a time.
   The stack's own `reload` is not wrapped in it.
2. **Run `stack.mjs status` before you call something a bug.** `OLD CODE` means the running service is behind your tree.
   After an edit use `reload <service>`; after a change in a package use `reload changed`; the proof at the end is one
   `reload all` without `--loose`.
3. **The worker and file-service are rebuilt together** when the worker's answer or a shared package changed.
4. Test users have **real daily allowances**. A "limit reached" answer may be somebody else's use today.
5. Never remove another tester's data, and ask before `stack.mjs stop`: it ends the stack for everybody.
6. The stack uses made-up files only (`samples.mjs` makes them, the scanner's test string included). Never a real user's file.

## What the stack does not prove

- **Real model accuracy.** The planner is keywords, and in `case` mode it is handed the right answer. A pass means the plan
  was carried out right, not that a model would have made it. Measure that with `apps/claw-routing-service/scripts/classifier-accuracy.mjs`
  (it costs model calls) and `tools/file-cases` (`npm run file-cases`).
- Sending to Drive, image generation, platform links, nginx and TLS, and the largest uploads.
- Production. Say "not run" for what you did not run, in the QA record.

## Traps

- A conversion that waits is normal under many testers: file-service lets requests wait for their turn (see the runbook, "Busy").
- A type error in somebody's half-written file stops a build. `reload <service> --loose` builds past it for your own try, and
  lists what it passed.
- Do not edit a file that a running build reads.
