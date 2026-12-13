# Runbook: set the Highlight Studio speech chains

Decision: [ADR-303](../13-adr/adr-303-highlight-quality-speech-moments-research.md) (hints and chains:
[ADR-247](../13-adr/adr-247-highlight-speech-pieces-and-forced-cuts.md) amendment). Built and unit-tested, **not deployed**.
Nothing here needs an env var. Deploy order first: file-service, then chat-service, then live-service.

What the two chains do. Both are optional lists of platform speech models in the Highlight policy.

| Chain                        | Used by                                                        | Owner's choice (2026-12-13) |
| ---------------------------- | -------------------------------------------------------------- | --------------------------- |
| Whole video (`speech`)       | TRANSCRIBE: every piece of the source's audio                  | Gemini Flash-Lite           |
| Clip captions (`speechClip`) | The re-hear of each chosen clip, before its captions are built | Gemini Flash                |

Empty means file-service picks its own models, exactly as before. The first three entries are sent; each must be a model
that hears audio on Gemini or OpenAI.

## Before you start

| Check                                      | How                                                                                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| The release is deployed in the right order | file-service first. An older file-service answers 400 to the new fields and every speech piece fails.                                |
| The provider has credit                    | A provider with no credit is skipped for 60 s and the walk goes on to the next one: that is how a job once reached the weaker model. |
| You can edit the policy                    | `ADMIN_HIGHLIGHTS_MANAGE`. A save makes a new immutable policy version.                                                              |

## Set the chains

1. Open `/admin/highlights`, Overview and settings, the policy editor, the platform models section.
2. In "Platform speech models for the whole video, in order (optional)" pick the model with the chat dropdown. Never type a
   name: the screen offers only audio-capable models on Gemini or OpenAI.
3. In "Platform speech models for clip captions, in order (optional)" pick the clip model the same way.
4. Save. The server checks each entry against connector-service's catalogue. A refused save names the problem
   (an entry that is not in the catalogue, or on a connector that cannot hear audio, is `UNKNOWN_MODEL`). While
   connector-service is down an entry the active version already holds still saves, so the emergency stop works.
5. Start one short job and read its speech rows: in `highlight_provider_costs` the rows with stage `TRANSCRIBE` and an
   idempotency key starting `hl-stt:` carry the provider and model that heard each piece (a re-heard clip piece has `:clip:`
   in its key). The model should be the first one you picked. A job already running keeps the policy version it was pinned to.

## What to watch

- **No language in the lines.** The language comes from the research brief, else from the script of the title. A Latin
  title and no brief send no language; the context still carries the title. A first pass has no brief (research runs after
  speech today), so a very short or unscripted video may still be heard in the wrong language. Continue a failed job and
  it uses the brief.
- **A title appears in a transcript of silence.** OpenAI echoes its `prompt` on silent audio. Known, not mitigated:
  put Gemini first.
- **The estimate grows.** The clip re-hear and the caption correction are platform lines in the estimate. Free is paid by
  the platform inside the daily budget. Highlight's speech calls are in `highlight_provider_costs`, not on
  `/admin/speech-costs` (that page shows only the user-metered paths).

## Roll back

1. Publish a policy version with both chains empty (or roll the policy back to a version that does not name them).
2. Only then roll live-service back to an older image: an older live-service refuses a policy version that carries
   `speech`, `speechClip`, `candidatesPerClip` or `maxCandidates`.

## The shortlist numbers

`candidatesPerClip` (default 5, bounds 1 to 10) and `maxCandidates` (default 150, bounds 1 to 300) are optional policy keys.
They are the integer fields "Candidates shortlisted for each clip asked for" and "Most candidates one job shortlists" in the
same policy editor; blank means 5 and 150. A higher value judges more moments and costs more (about `ceil(shortlist / 8)`
judge calls for each pick), so raise them only on purpose and read the new estimate first.
