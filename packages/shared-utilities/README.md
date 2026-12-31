## Nest-free URL guard subpath (2026-12-05)

`./url-guard` re-exports `assertSafeRequestUrl`/`declaredHost` straight from `request-url.utility`,
skipping the package root's `fetch-client.utility`/`axios-client.utility` (both import
`@nestjs/common`). A non-Nest consumer that needs the TD-038 SSRF guard — `apps/claw-security-watchdog`
is the first — imports this subpath instead of reimplementing the check, the same way
`apps/claw-security-watchdog/src/alerting/mailer/watchdog-alert-mailer.ts` already uses `./email` only.

### Priced media model matching (2026-11-01)

`isPricedMediaModel` (media-output-model) ignores the Gemini `models/` prefix and a trailing snapshot date
(`-YYYY-MM-DD` or `-YYYYMMDD`), so a dated snapshot of a priced model is the same model. The connector sync and the
exposure migration both use it, and sync never marks a known priced media model REMOVED when a provider's list omits it.

## Retired media models (2026-11-01)

`RETIRED_MEDIA_MODEL_KEYS_BY_PROVIDER` lists media models the provider shut down or is shutting down (Veo 3.1, the Gemini 3.x image previews, and the 2.5 / 3.1 preview TTS models that stop on 2026-12-18; `gemini-3.8-flash-tts` and `-flash-lite-tts` are priced since 2026-11-29); `isPricedMediaModel` returns false for them. `video-model-catalog.constants.ts` holds the video model patterns and the AUTO model per provider (`gemini-omni-*` is the Gemini video model); the old copies in `video-generation.constants.ts` are unused.

## Nano Banana 2.1 (2026-11-01)

`gemini-nano-banana-2.1` is a priced Gemini image model and the image pattern recognises the `gemini-nano-banana*` id.

## Image edit capabilities (2026-12-24)

`IMAGE_EDIT_CAPABILITIES` (`image-output-model/`) is the one table that says which image provider can use a reference picture, which can take a mask, how many pictures each takes (`maxReferences`) and which model does the edit (`imageEditModelFor`). Order: Gemini (14 pictures, `gemini-nano-banana-2.1`), OpenAI (1, mask, `gpt-image-2.6-flare`; `gpt-image-2.5`/`2.6` ids are kept), Grok (1, no mask, `grok-imagine-image`), local SD (1), ComfyUI (none). Routing, chat-service and image-service all read it. `gpt-image-2.6-flare` and `-sunburst` are in the priced OpenAI set.

## Generation mentions read in one pass (2026-11-29)

`generation-request/` no longer holds a pattern that re-reads a run of spaces from each of its
characters. `writingHandovers` (`writing-handover.utility.ts`) finds ", then draw …" handovers in one
scan (the regex it replaces took 13 to 18 s on a 200,000-character sentence; now about 7 ms), and
`stripRequestPrefix` (`request-prefix.utility.ts`) removes greetings word by word instead of one
pattern with a repeated group. The openers and the hard handover write an optional part as `(?:x|)`,
and the verb pattern is built from fixed strings, so the file passes the security lint with no
warning. The same matches as before: `__tests__/generation-mention-linear.spec.ts` runs the old
patterns beside the new code on 21,000 generated inputs. `requestSentences` still re-reads a
sentence once per handover; its only caller, `generationRequestText`, passes at most 1,499
characters.

## Audio input bucket (2026-11-29)

`toRawTokenBreakdown` splits `audioPromptTokens` out of the fresh prompt into `audioInputTokens` (disjoint,
never counting cached tokens twice); `calculateCostMicroUsd` and `estimateInputCostMicroUsd` price it at
`audioInputPerMillionMicroUsd`, else the input rate. `extractGeminiUsage` reads it from
`promptTokensDetails` (modality `AUDIO`).

## network-address (SSRF range table, 2026-11-30)

`isPublicIpAddress`, `isPublicUrlHost`, `isCloudMetadataHost`, `isInternalHostname`, `unbracketHost`. The one table of
non-public ranges for the research, workspace, connector and image guards, and for the metadata refusal in
`assertSafeRequestUrl` (which before this matched metadata by exact text, so `[fd00:ec2::254]`,
`[::ffff:a9fe:a9fe]`, `100.100.100.200` and `metadata.google.internal.` passed). `isPublicIpAddress` fails closed on
anything that is not an IP. The host checks read text only: a caller that resolves a name must check every answer and
connect to the address it checked. plugin-service and live-service keep their own copies, so add a range in all three.
`FORBIDDEN_REQUEST_HOSTS` was removed (no importer outside this package).

New exports: rebuild this package before restarting a dev service that imports them. The dev containers watch service
source, not this package's `dist`.

## Cached audio bucket (2026-11-30)

`extractGeminiUsage` reads cached audio from `cacheTokensDetails` (modality `AUDIO`). `toRawTokenBreakdown` takes it
out of both the cached and the fresh audio counts, so it never moves fresh text onto the audio rate;
`calculateCostMicroUsd` prices it at `cachedAudioInputPerMillionMicroUsd`, else the cached rate. No new export. A
dev container built before this needs this package and `shared-types` rebuilt, or the services that name the new
fields fail to compile.

## Long-prompt tiers and audio tokens (2026-11-30)

Weighted-token and affordability math price a prompt above a model's long-prompt threshold at its tier rates,
and a hold switches to the tier at 80 percent of the threshold so it cannot be smaller than the charge.
`extractOpenAiCompatibleUsage` reads audio and cached-audio prompt tokens, capped by the prompt and cached
counts.

## OpenAI cache writes (2026-12-10)

`extractOpenAiCompatibleUsage` reads `prompt_tokens_details.cache_write_tokens` into `cacheCreationPromptTokens`. It is
part of `prompt_tokens`, billed above plain input (OpenAI gpt-5.6 and later: 1.25x). No new export.

## pinned-egress (ADR-245, 2026-12-01)

`pinnedFetch`, `resolveApprovedAddresses`, `sendPinnedRequest`, `createPinnedLookup`, `startPinnedEgressProxy`,
`isPlatformChosenHost`, `PinnedEgressError`. Use it for every URL the platform did not choose (rule 21, "Outbound
requests to a URL the platform did not choose"). `assertSafeRequestUrl` stays a synchronous text guard for
platform-chosen hosts and did not change. `sendPinnedRequest` sets `agent: false`: the default agent reuses a pooled
socket without calling `lookup`. It sends `fetch`'s `User-Agent` and `Accept` unless the caller sets them, fails a
body read with the signal's reason, closes the socket when a body is cancelled, and gives up with `TIMED_OUT` after
`idleTimeoutMs` (default five minutes) of silence. Node only (the browser never imports the package root).

`pinnedAxiosConfig(url)` (2026-12-11) is the same pin for an axios call to a connector base: spread it after the
request's own config. `{}` for a platform-chosen host; otherwise fresh agents with the pinned `lookup`, `proxy: false`
and `maxRedirects: 0`. Private addresses are allowed, cloud metadata never. It throws before anything is sent.

The metadata table also holds the AWS ECS and EKS credential addresses (`169.254.170.2`, `169.254.170.23`,
`fd00:ec2::23`) and Google's IPv6 metadata address (`fd20:ce::254`), so `allowPrivate` never admits them.

## gemini-thinking (ADR-250 amendment, 2026-12-01)

The one table for Gemini's hidden thinking, used by chat-service (Highlight picks) and live-service (platform calls).

- `geminiThinkingSetting(connector, model)`: `{ reasoningEffort?, extraOutputTokens }`. Only the `GEMINI` connector;
  nothing for lite models. A Pro model cannot be turned off and gets `GEMINI_PRO_THINKING_ROOM_TOKENS` (2,048) to add
  to `max_tokens`. Probe a new Gemini model before it gets `minimal` (3.7 and 3.8 Flash refuse it with a 400).
- `unreportedOutputTokens(body)`: `total_tokens - prompt_tokens - completion_tokens`, never below 0. Gemini reports
  its thinking only in the total. A provider that already counts reasoning in completion gives 0, so
  `completion + unreported` counts each billed token once. chat bills users for it through one rule
  ([ADR-357](../../docs/13-adr/adr-357-the-user-pays-for-thinking-once-on-every-provider.md)).

## private-key (2026-12-03)

`findPrivateKeySpans(text)` returns every private key block (PEM, encrypted, OpenSSH, PGP, DSA): BEGIN line through END
line, or, with no END line, through the key material that follows. `PRIVATE_KEY_HEADER_PATTERN` is the non-global test
for a BEGIN line. Detection uses the pattern; anything that hides a key uses the spans, never the BEGIN line alone (that
published key bodies in threads-service). Linear, timed on 250,000-character hostile inputs. Used by threads, chat, file
(artifacts), workspace (handoff) and agent (risk score). memory-service still has its own copy of the span finder.
Rebuild this package before restarting a dev service that imports it.

`./content-disposition` re-exports `contentDispositionHeader` and `ContentDispositionType` alone, for a service that must not load the
root barrel (security-watchdog export downloads, ADR-277).

## Context window for new OpenAI generations (2026-12-10)

`model-context-window` matches OpenAI by family (`gpt-5` and every later generation: 400,000 tokens), so a new
`gpt-6` id gets a real window on the day it appears instead of the assumed default. chat-service sizes the reply
from it. A dev container built before this needs the package rebuilt.

## Markdown made from real content (ADR-315, 2026-12-22)

`markdown-source` turns rows and plain lines into Markdown that renders as the same rows and lines: user text is escaped
and building stops at the caller's cell and character limits. Never pad rows to the widest one before checking a limit.
`prompt-echo` recognises a generated file that only repeats the request.

## Copyright footer on every mail (ADR-316)

`createSmtpEmailTransport` adds the ClawAI copyright line and the `https://claw-ai.co` link to any text or HTML
body that does not already carry it. Do not add a second footer in a caller, and never send through nodemailer
directly.

## scratch-directory (2026-12-22)

`createScratchDirectory(prefix)` makes a private temp folder named after the host and the process.
`sweepScratchDirectories(prefix)`, called in `onModuleInit`, removes what dead processes of the same host left and never a
folder of another host (container) or of a running process, so several replicas may share a host. Use both for any new
temp folder that holds bytes of a user: a `finally` does not run in a killed process. Used by file-service
(`claw-transform-`, `claw-link-zip-`, `claw-extract-`) and live-service (`claw-platform-media-`).

## Empty answers and the OpenRouter model list (2026-12-24)

- `fetch-client`: a 204 or 205 answer has no body by definition, so `data` is `undefined` and the call succeeds. Any other
  answer must still be JSON.
- `connector-presets`: OpenRouter is asked for `?output_modalities=all`. Without it the list holds text models only.
  connector-service gives each media model its own kind and keeps it hidden until an admin shows it.

`isSmtpReachable` (email): asks whether the mail server answers and takes the login, so a batch sender claims nobody
while it is down.

`mediaProviderAliases` (media-price-connector): every name one provider is known by (`GEMINI`, `IMAGE_GEMINI`, `VIDEO_GEMINI`,
...), for a plan check that must refuse under any of them.
