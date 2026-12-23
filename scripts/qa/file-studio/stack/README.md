# File studio test stack

One throwaway copy of the file studio chain, as real processes built from this tree with the production
Dockerfiles: Postgres, Redis, RabbitMQ, ClamAV, the convert worker, auth, routing, chat, file and file-generation.
Only the AI models are scripted. Every port is on `127.0.0.1`.

Run everything from the worktree root. On Windows use an upper-case drive path.

## Start, reload, stop

```sh
node scripts/qa/file-studio/stack/stack.mjs up             # start and seed; builds only what has no image yet
node scripts/qa/file-studio/stack/stack.mjs reload chat-service   # after a code change: rebuild and swap ONE service
node scripts/qa/file-studio/stack/stack.mjs reload changed # everything that runs older code than this tree
node scripts/qa/file-studio/stack/stack.mjs reload all     # rebuild everything, once, at the end
node scripts/qa/file-studio/stack/stack.mjs reload fake    # after a change in stack/fake/**: a restart, seconds
node scripts/qa/file-studio/stack/stack.mjs status         # health, build time, memory, and which service is OLD CODE
node scripts/qa/file-studio/stack/stack.mjs logs file-service 200
node scripts/qa/file-studio/stack/stack.mjs users
node scripts/qa/file-studio/stack/stack.mjs plans 5        # the last file plans the scripted planner gave
node scripts/qa/file-studio/stack/stack.mjs stop           # removes its containers, volumes, images and state
```

Services: `convert-worker`, `auth-service`, `routing-service`, `chat-service`, `file-service`, `file-generation-service`.

- The services run compiled images, so an edit shows only after `reload`. **Run `status` before you call something a
  bug**: `OLD CODE` means the running service is behind the tree, and names the newest file it does not have.
- A change in `packages/**` counts for every service that uses the package; `reload changed` finds them.
- Users, threads and files stay across a reload. The service answers nothing for about 15 seconds while it is swapped,
  so a connection error then is the reload of another tester, not a bug.
- A failed build leaves the running copy alone, prints the first errors and exits 1. The whole build log is
  `.clawai-lab/fstudio-stack/build-<service>.log`. A new image is loaded once on the side before the
  swap, and one that still does not start is put back to the copy that ran before (`fstudio/<service>:previous`).
- On a shared tree the type error is often somebody's half-written file. `reload chat-service --loose` builds past it and
  lists what it built past. Good for trying your own change; the proof at the end needs a `reload all` without `--loose`.
- Two testers can reload at once. The same service waits its turn.
- On a PC with a shared queue for heavy work, name its script once: `stack.mjs queue <script>`. Every build then runs
  as `sh <script> docker build ...`. Do not also put `reload` itself behind the queue: it would hold two places.
- `stop` ends it for everybody. Ask the other testers first.

## Test it

```sh
node scripts/qa/file-studio/stack/samples.mjs <dir>        # small made-up inputs, EICAR included

# file-service and the worker, on the endpoint chat calls
node scripts/qa/file-studio/stack/transform.mjs --user 1 --in a.csv --to xlsx,json --out <dir>
node scripts/qa/file-studio/stack/transform.mjs --user 4 --action edit --in p.png --to jpg --ops '[{"type":"resize","width":200}]' --out <dir>

# many users in the same second: how many got their file, and the longest wait (each one costs a daily slot)
node scripts/qa/file-studio/stack/same-second.mjs --in photo.png --to jpg --requests 24

# file-generation, on the endpoint chat calls
node scripts/qa/file-studio/stack/create.mjs --user 8 --format PDF --content-file note.md --out <dir>
node scripts/qa/file-studio/stack/create.mjs --user 8 --format DOCX --kind TRANSLATION --source a.docx --lang ar --out <dir>

# the whole chain, as a user does it
node scripts/qa/file-studio/stack/chat.mjs --user 6 --text "هاتها mp3" --in tone.wav --out <dir>
node scripts/qa/file-studio/stack/chat.mjs --user 6 --text "word" --thread <threadId> --out <dir>
```

Each prints one JSON object. Several `--in` files: repeat the flag. Exit code 0 is done, 1 is a refusal by the
product, 2 is a broken call. For chat, `ok: true` only means the turn ended: read `outcome`, `reply` and `files`,
because a question or a refusal is a finished turn without a file. `--verbose` prints the whole message metadata.

| Users | Plan      |
| ----- | --------- |
| 1 2 3 | free      |
| 4 5   | starter   |
| 6 7   | plus      |
| 8 9   | pro       |
| 10    | team      |
| 11    | scale     |
| 12    | unlimited |

The accounts are `user01@fstudio.test` to `user12@fstudio.test`. Daily allowances are real and shared by everybody who
uses that number, so a "limit reached" answer may be somebody else's use.

| Service         | Address                                |
| --------------- | -------------------------------------- |
| auth            | `http://127.0.0.1:47001/api/v1`        |
| chat            | `http://127.0.0.1:47002/api/v1`        |
| routing         | `http://127.0.0.1:47004/api/v1`        |
| file            | `http://127.0.0.1:47006/api/v1`        |
| file-generation | `http://127.0.0.1:47013/api/v1`        |
| fake            | `http://127.0.0.1:47080/__fake/health` |

## The scripted model

The planner answers in this order, and `plannedBy` in the chat output says which one it was:

1. `scripted`: the plan you gave with `--plan '{"action":"edit","sources":["ATT1"],"outputFormats":["same"],"ops":[{"type":"resize","width":400}]}'`.
2. `case`: the request is, word for word, a row of `tools/file-cases/cases`. That row's expected plan is returned.
3. `rules`: English and Arabic keyword rules in `fake/planner.mjs`.

`POST /__fake/plan {"message","plan","near":"budget.xlsx"}` gives a plan only to a chat that lists that file.
`POST /__fake/answer {"when":["words in the prompt"],"text":"..."}` sets what a writer or edit planner says; newest first.
`POST /__fake/turn {"message","plan","archive","near","slowMs"}` scripts one turn of a chat for 90 seconds: routing's
reading, the archive model's answer, and a wait. The password in `message` may arrive hidden.

Whole chats with real files (56 of them, every turn with the outcome a user expects):
`node scripts/qa/file-studio/conversations/run.mjs --in <samples> --out <dir> [--only A01,B02] [--at-once 3]`.
The other 52 run through the managers: `file-turn.whole-chats.spec.ts` of chat-service.

`POST /__fake/watch {"words":[...]}` makes the fake search every model request, whole, for those made-up passwords;
`GET /__fake/leaks` lists the calls that held one (the number of the word and a piece of text around it).
`node scripts/qa/file-studio/conversations/passwords-check.mjs watch` before the conversations and `... check` after them
also reads the container logs and every database. The user's own stored message keeps what he typed (ADR-312);
anything else that holds a password is a fault.

`GET /__fake/log?last=50` lists every model call. `POST /__fake/slow {"ms":5000}` delays the models (0 to end it).

## What it does not prove

- **It says nothing about how well a real model understands a request.** The planner is keywords, and in `case` mode it
  is handed the right answer. A pass here means the plan was carried out correctly, not that it would be made.
- Written text, translations and projects are fixed sentences. Judge the file, not the words.
- Image, workspace, research, plugin, live, connector and payment services are not here. The fake answers 503 for them,
  so Drive sending, image generation, platform links and web pages cannot be tested.
- ClamAV and its signatures are real, from the date of its image. No updates are fetched.
- Traffic is plain HTTP between services and there is no nginx, so TLS and proxy limits are not covered.
- Memory is capped at 6 GB in total. The worker has its production limits; file-service has 600 MB here, 6 GB in
  production, so do not use this stack to judge the largest uploads.
- file-service works on 8 conversions at once for all users (`file.transform.maxConcurrent`), 2 per user; the rest wait
  their turn, up to a minute, 60 in all and 4 per user. With many testers a conversion can therefore take longer than usual.
  "The file service is busy" now means a full line or a whole minute of waiting: look at it.
