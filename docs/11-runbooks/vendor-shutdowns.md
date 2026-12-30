# Vendor shutdowns

A vendor closes a model on a date. If a default still names it, users get errors on that day. This list and a
test give 30 days of notice.

## Where

- The dated list: `tools/lib/vendor-shutdowns.constants.mjs` (`VENDOR_SHUTDOWNS`, with vendor, id, date, kind, replacement, source).
- The places where a model is a default when nobody names one: `DEFAULT_MODEL_SITES` in the same file. A site may give an `end` pattern: a registry setting default is read from its `key:` line to the closing `}),` (file-service `file.stt.*Model`); a new `ModelId` registry setting needs a site of its own.
- The test: `tools/__tests__/vendor-shutdowns.test.mjs`. It fails when a default model closes within 30 days or is closed already, and prints file, model, date, days left and replacement.

## Kinds

- `shutdown`: the model stops answering.
- `reroute`: the vendor sends the id to another model; the price and the answers change.
- `price`: the model stays; its price changes on that date. Never fails the test; seed the new price on the date.

## When the test fails

1. Change the default to the replacement named in the failure (a model is picked from the shared picker, never typed: rule 71). Check the new model has a price row; an unpriced model is refused.
2. Only if that is impossible before the date, add a waiver to `VENDOR_SHUTDOWN_WAIVERS` with `id`, `file`, `until` (ISO date) and `reason`. A waiver ends on its own date.

## When a vendor announces a date

1. Add an entry with the date from the vendor page and the page as `source`.
2. Add a new default site to `DEFAULT_MODEL_SITES` when a new place chooses a model.
3. Mark anything copied from a summary, not read on the page, with `note: '... not verified'`.

## When a chat model retires (stored picks must keep working)

A default is not enough: threads, helper roles and published chains store the name. In one change:

1. Read the date: `POST https://ollama.com/api/show {"model":"<id>"}` gives `retirement_on`; check every model of `/api/tags`, not only the announced ones. The lifecycle page can lag (on 2026-12-30 it listed none).
2. Check the successor is synced, exposed, priced and in routing's registry, and costs no higher class (a higher class locks plans out).
3. Add it to `OLLAMA_MODEL_RETIREMENTS` (chat-service `model-retirement.constants.ts`) and, in the coding agent, `retired-models.constants.ts`. Chat then answers a stored or sent old name with the successor from the date on.
4. Write data migrations for stored choices (chat threads, routing assistant roles and published chains, highlight and live policy versions). History (messages, jobs, usage) is never rewritten.
5. Change the defaults and seeds, and add the entry and any new default site to the list above.
6. After deploy: connector sync, router model discovery and sync, then count the old names again.

Ollama Cloud, 2027-01-07 00:00 PST (ADR-338): `glm-5.2`, `kimi-k2.7-code`, `kimi-k2.6`, `muse-spark-open` to `glm-5.4`; `deepseek-v4-pro` to `deepseek-v4.1-flash`.

## Open items on 2026-12-24

- Defaults failing today: `tts-1` and `gpt-4o-mini-tts` (no longer a default anywhere since 2026-12-24: image-service audio and chat "Read aloud" both default to the speech list Grok, ElevenLabs, Google; an admin list that still names `tts-1` is skipped from 2027-01-06), `gpt-image-1`, `chatgpt-image-latest`, `gemini-omni-1.1-flash` (two files).
- `gemini-2.5-flash-preview-tts`: 2026-12-18 (repository comment) or 2027-01-30 (research file). Read the Google page and keep one.
- `groq/compound`: 2026-09-21 listed, current status not verified.
- Ids `o3-deep-research`, `o4-mini-deep-research`, `antigravity-preview-05-2026` are inferred from prose, not verified.
