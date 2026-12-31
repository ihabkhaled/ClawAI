# Routing module notes

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

## Short file requests (file understanding v2)

One classifier (`TurnIntentManager`), no second planner. It fills the `FileIntent` contract of
`@claw/shared-types` when `message.created` carries `fileManifest`
(`{ items: [{ handle: ATT1|LINK1|FILE1, name, mimeType?, sizeBytes?, pages?, durationSec? }], pendingQuestion? }`,
newest first). Without the manifest, or with `routing.fileIntentEnabled` off, no `file` part is published.

Who reads a turn when no model answers (`fallbackFileRequest`):

| Turn                                                                  | Reader                                              |
| --------------------------------------------------------------------- | --------------------------------------------------- |
| Runtime V2 agent run                                                  | none: a file there is a tool call, never a file job |
| with the manifest                                                     | `fallbackFileIntent` alone                          |
| no manifest (evaluate endpoint, replays, refs that could not be read) | `fallbackFileIntent`, then `detectFileIntent`       |
| `routing.fileIntentEnabled` off                                       | `detectFileIntent`                                  |

`detectFileIntent` stays for what the strict reading cannot judge: long messages and "export the report" with no format.
`file-keyword-guard.utility.ts` gives it the same word classes, so code and talk about a format stay chat there too.
`file-not-asked.utility.ts` keeps two more as chat there: a file that is part of a screen ("a file upload button") and a file
that is only read ("5 facts from the document"), in the 13 languages.

- The model picks handles, formats and typed ops only. `gateFileIntent` decides the rest: unknown
  handle = ask, unknown format = refuse by name, convert with no format = ask, never a TXT default,
  never the same question twice. Which engine is deployed is the dispatcher's check.
- `turnIntent.file` is published next to `kind`; byte operations are published as `FILE`.
- `null` in a model answer is "not given" (`withoutNulls`); a trim or resize left with no number becomes a VALUE question.
  A format may come back as a word ("Word", "excel", "وورد"): `formatNamed` reads it.
- No source named: `sourcesFor` takes what is attached now, then the file the last answer made, then the only file, then the
  last answer. Merge, compare, mail merge, zip and pictures to one PDF take every attached file. Never guessed for a delete.
- `send_file` keeps `library`: a stored file named in the message is looked up, never replaced by the file of the chat.
- `answer_only` wins over a refusal beside it: a question about fraud is not fraud.
- No model (down, local-only): `fallbackFileIntent` reads the message once per language, word by word, with the word classes of
  `constants/file-lexicon-*.constants.ts`. Every word known and no subject ("png please", "صغرها") = a bare request on the one
  possible file or the last answer (`readBareRequest`). A document with its own subject = new content (`readNewContent`).
  One word nobody knows, code, or two readings = chat. A missing word costs a file and never makes one, so add words, not
  sentences. Mentions, negations, pastes and addresses the manifest does not list stay in chat.
- The table that proves it: `__tests__/fixtures/file-request-cases.json` (`[message, chat, wanted]`, over half plain chat).
  Write the wanted value from the user's side before running. The same table against the real model:
  `apps/claw-routing-service/scripts/classifier-accuracy.mjs` (`--dry-run` sends nothing, `--export` writes the cases).
  Naming the file is not asking for a format: "summarize this pdf" is chat, "pdf pls" and "make it a pdf" are files.
- Messages of one to six words in 40 languages: `tools/file-cases/short/short-messages.json`, read here
  (`routing.short-messages.spec.ts`), with spoiled model answers (`routing.sloppy-answers.spec.ts`) and carried out in
  chat-service (`file-turn.short.spec.ts`).
- Short changes of a file without a model ("lefha ymen", "pages 2-5 bs", "اقفلها بباسورد"): `readFileEdit` reads them before
  everything else. Every word must be in `constants/file-edit-words.constants.ts` and allowed for that change, and a file of a
  kind that can take it must be attached now or made by the last answer. One other word, or no such file = chat. "Where is
  the contract file" and "delete the rent file" (`readStoredFile`) only search or ask: chat always confirms a delete.
  Table: `tools/file-cases/short/short-edits.json`, two thirds of it look-alike chat. Not read by words: the last seconds or
  last page, mute, unlock, and a one-file change with several files attached.
- When the words say everything, they settle what a model left open or mixed up (`settleWithWords`): a question, an edit with
  no change, a lost second file. An unreadable `file` part beside kind `TEXT` is read from the words too.
- `language` is the word list that covers most of the message (`languageOfWords`), `und` when none does. It decides
  the language of the reply, so a new word list needs its tag in `FILE_LEXICONS`.
- `previousTurnKind` is absent on the first message of a chat: "write my CV in word" is then a new file.
- A question word is only a mention when the sentence asks for nothing: "make a pdf on how to bake bread" is a file
  (`isFileMentionOnly`; it also guards the keyword detector that runs without a manifest).
- A `FILE` answer whose file part is missing or rejected is never sent to the model writer: a plain short request is
  read by the fallback. Else it becomes one question only when a file is in the chat or the words point to one
  (`pointsToAFile`), and a plain chat answer otherwise, or when a question is already open.
- Format words per locale: `constants/file-format-aliases.constants.ts`. Mention guards:
  `constants/file-mention.constants.ts`. Settings: `settings/file-understanding.settings.ts`.
- Live model accuracy on the file cases is not measured.
- Library actions (`search_files`, `delete_files`, `send_file`) carry `library` or `destination`, never an output
  format, and are published as `TEXT`: no writer or generator runs. Nothing to delete or send named = a question.
- Sound made from words (THREAD, PASTE or nothing to mp3) is `AUDIO_SPEECH`, not a byte conversion.
- No model: `smaller` / `صغرها` alone compresses the one possible file; after an answer that made a file, FILE1 is it.
  An exact file request is read before the picture keywords.
- `POST /api/v1/internal/routing/turn-intent` (service token) gives the same reading to the chat surfaces that never
  publish `message.created` (Compare, Consensus, Escalation, the labs). `localOnly` never reaches a model.
