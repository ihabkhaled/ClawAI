# Media Tools Settings (rule 76)

Every tunable number of the media tools build is an admin setting in the settings registry, never a constant or an env var.
This page lists the groups, the default and the allowed range of each. **Read from the settings code on 2026-12-24**; the code wins
if this page and the code differ. Nothing here has been tried with a real vendor yet, so no default is proven by a real run.

Where to change them:

| Service       | Admin route                                        | Permission to read / write                    | Notes                                                                                   |
| ------------- | -------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------- |
| image-service | `/api/v1/admin/media/tunable-settings`             | `ADMIN_SYSTEM_VIEW` / `ADMIN_SETTINGS_MANAGE` | Tables `tunable_settings`, `tunable_setting_history`; edit takes effect without restart |
| chat-service  | the chat settings registry (admin settings screen) | not checked for this page                     | Groups `chat.vendor*`                                                                   |
| file-service  | the file settings registry (admin settings screen) | not checked for this page                     | Groups `file.compose.*`, `file.stt.*`                                                   |
| auth-service  | the auth settings registry (admin settings screen) | not checked for this page (marked Dangerous)  | `auth.mediaMarginBps`                                                                   |

The nginx location for the image-service route is in `infra/nginx/locations.conf` and `nginx.distributed.conf.template`. nginx
bind-mounts single files, so after a change recreate the nginx container; a reload is not enough
([runbook](../11-runbooks/runbook-nginx-stale-config.md)). Registry how-to: [runbook-registry-settings](../11-runbooks/runbook-registry-settings.md).

A relation is checked on save: `defaultSeconds` is not above `maxSeconds`, `parallelShots` not above `maxShots`,
`confirmAboveCents` not above `maxCostCents`, `shotTimeoutMinutes` not above `jobTimeoutMinutes`, `perUserAtOnce` not above `queueLimit`.

---

## Switches (image-service)

| Key                                                           | Default                       | What it does                                                                                                                                                                 |
| ------------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `media.enabled`                                               | on                            | Master switch. In the code read on 2026-12-24 it gates pictures and audio only, not video.                                                                                   |
| `media.image.enabled`                                         | on                            | Pictures. Off gives `PICTURES_DISABLED` before any row, hold or vendor call.                                                                                                 |
| `media.speech.enabled`                                        | on                            | Speech.                                                                                                                                                                      |
| `media.music.enabled`                                         | on                            | Music.                                                                                                                                                                       |
| `media.openrouterVideo.enabled`                               | **off**                       | Single-clip OpenRouter fallback. Also `maxBytes` (40 MiB, 1 MiB to 50 MiB), `startSeconds` (60, 5 to 180), `pollSeconds` (30, 5 to 120), `downloadSeconds` (180, 10 to 180). |
| `media.video.projectsEnabled`                                 | **off** (on in production)    | Multi-scene video projects. First of three switches. Off stops new ones only; made and running videos go on.                                                                 |
| `media.video.motionEnabled`                                   | on (seeded on 2026-12-24)     | Drawn video (and the Free plan video). Does nothing while `media.video.projectsEnabled` and `file.compose.enabled` are off.                                                  |
| `media.video.filmedEnabled`                                   | on                            | Filmed scenes made by a video vendor.                                                                                                                                        |
| `media.video.captionsDefault`, `musicDefault`, `voiceDefault` | on                            | What a new project asks for before the user changes it.                                                                                                                      |
| `media.video.shape.landscape`, `portrait`, `square`           | on                            | Which shapes are allowed.                                                                                                                                                    |
| `media.safety.timeoutSeconds`, `model`, `refuseAtPercent`     | 20 s, `gemini-decision-2`, 50 | How long the judge is waited for, which decision model judges, and how sure (percent) it must be to refuse.                                                                  |
| `media.safety.connectorTimeoutSeconds`                        | 10 s                          | 2 to 60. Longest wait for the judge's connector key; past it the check counts as unanswered.                                                                                 |
| `media.safety.cacheMaxEntries`, `cacheTtlMinutes`             | 2,000 / 60                    | 100 to 20,000 / 1 to 1,440. Verdicts reused for identical requests. Neither can switch the check off.                                                                        |
| `media.check.timeoutSeconds`, `maxInputBytes`                 | 30 s / 5 MiB                  | 5 to 120 / 256 KiB to 20 MiB. One look of the quality judge; a slower or bigger one leaves the clip unchecked.                                                               |
| `media.check.enabled`                                         | **off**                       | Quality check of a finished video by a judge. `media.check.passScore` default 70.                                                                                            |

Switches in other services that gate video: `file.compose.enabled` (off) and the frontend constant
`VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED` (false; not a setting, a code constant for the public page).

## Video limits and money (`media.video.*`, image-service)

| Key                    | Default | Range               | Meaning                                                                    |
| ---------------------- | ------- | ------------------- | -------------------------------------------------------------------------- |
| `maxSeconds`           | 60      | 5 to 600            | Longest video                                                              |
| `defaultSeconds`       | 15      | 3 to 600            | Length when the user does not say                                          |
| `maxHeight`            | 720     | 360, 480, 720, 1080 | Tallest picture                                                            |
| `defaultHeight`        | 720     | 360, 480, 720, 1080 |                                                                            |
| `maxShots`             | 8       | 1 to 20             | Scenes per video                                                           |
| `parallelShots`        | 2       | 1 to 4              | Scenes made at once                                                        |
| `maxPicturesPerVideo`  | 4       | 0 to 12             | Generated pictures in one drawn video (0 = none); each is paid from credit |
| `remakesPerShot`       | 1       | 0 to 2              | Repeats of a bad scene paid by the platform                                |
| `confirmAboveCents`    | 100     | 0 to 10,000         | Above this the user must press Start to confirm                            |
| `maxCostCents`         | 800     | 10 to 5,000         | Highest price of one video                                                 |
| `platformDailyCents`   | 2,000   | 0 to 100,000        | What the platform may spend a day on scenes it pays (repeats, Free videos) |
| `vendorClipsPerDay`    | 36      | 0 to 5,000          | Daily cap of clips from the rate-limited vendor (Google)                   |
| `jobTimeoutMinutes`    | 30      | 5 to 120            | Whole project                                                              |
| `shotTimeoutMinutes`   | 9       | 2 to 9              | One scene (must end inside the 15-minute money hold)                       |
| `pollSeconds`          | 8       | 2 to 30             | How often the worker asks a vendor                                         |
| `queueLimit`           | 10      | 1 to 100            | Projects waiting                                                           |
| `shotKeepDays`         | 7       | 1 to 90             | Finished scenes are deleted after this                                     |
| `leaseSeconds`         | 60      | 15 to 600           | Worker lease on a project                                                  |
| `workerTickSeconds`    | 10      | 2 to 120            | Worker loop                                                                |
| `workerConcurrency`    | 2       | 1 to 8              | Projects worked at once                                                    |
| `assembleAttempts`     | 2       | 1 to 5              | Tries of the final assemble                                                |
| `maxResumes`           | 8       | 1 to 50             | Resumes after a restart before the project fails                           |
| `quoteValidMinutes`    | 30      | 1 to 1,440          | How long the shown price stays valid                                       |
| `draftReleaseMinutes`  | 60      | 5 to 10,080         | A draft nobody started is released after this                              |
| `listPageSize`         | 20      | 5 to 100            | Projects per page                                                          |
| `captionChars`         | 60      | 20 to 80            | Caption line length                                                        |
| `endCardSeconds`       | 3       | 1 to 10             | ClawAI end card (Free only)                                                |
| `freePerMonth`         | 1       | 0 to 30             | Free plan videos a month                                                   |
| `freeMaxSeconds`       | 15      | 3 to 60             | Free plan video length                                                     |
| `refundTimeoutSeconds` | 15      | 5 to 60             | Longest wait for auth-service to refund a video that made no file          |
| `fadeMs`               | 300     | 0 to 1,000          | Dip to black between two filmed clips; 0 is a straight cut                 |
| `freeMaxCostCents`     | 15      | 0 to 200            | Most the platform pays for one Free video                                  |

## Storyboard limits (`media.director.*`)

`maxScenes` 20, `maxCharacters` 4, `maxPlaces` 4, `maxReferencesPerShot` 3, `maxShotPromptChars` 600, `maxTextChars` 280,
`maxItems` 6, `maxSayCharsPerSecond` 15, `maxMaterialChars` 6,000, `maxReplyChars` 24,000, `maxOutputTokens` 4,000. The storyboard is
written by the planner models an admin chose; there is no separate director role.

## Pictures, speech, music (image-service)

| Key                                                                | Default                                                                                       | Range                                               | Meaning                                                                                                                                                               |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `media.image.maxSide`                                              | 2,048                                                                                         | 512 to 4,096                                        | Longest side of a picture                                                                                                                                             |
| `media.image.referenceMax`                                         | 4                                                                                             | 0 to 6                                              | Reference pictures                                                                                                                                                    |
| `media.speech.voice1Model` to `voice4Model`                        | `grok-tts`, `elevenlabs/eleven-v4-turbo`, `gemini-3.8-flash-tts`, `gemini-3.8-flash-lite-tts` | model ids                                           | Voice slots, best first (chosen with the model picker, rule 71)                                                                                                       |
| `media.speech.maxLetters`                                          | 4,096                                                                                         | 100 to 100,000                                      | Longest text to speak                                                                                                                                                 |
| `media.speech.chunkLetters`                                        | 2,000                                                                                         | 200 to 20,000                                       | Text is split into pieces of this size                                                                                                                                |
| `media.speech.styleMaxLetters`                                     | 200                                                                                           | 1 to 2,000                                          | Delivery direction length                                                                                                                                             |
| `media.speech.timeoutSeconds`                                      | 180                                                                                           | 30 to 300                                           | One try                                                                                                                                                               |
| `media.music.firstModel`, `backupModel`                            | `lyria-4`, `lyria-3.5`                                                                        | model ids                                           | Music, backup used when the first is unavailable, over quota, timed out or unpriced                                                                                   |
| `media.music.maxLetters`                                           | 4,000                                                                                         | 100 to 20,000                                       | Longest brief                                                                                                                                                         |
| `media.music.styleMaxLetters`                                      | 200                                                                                           | 1 to 2,000                                          | Style words                                                                                                                                                           |
| `media.music.timeoutSeconds`                                       | 300                                                                                           | 30 to 300                                           | One try                                                                                                                                                               |
| `media.music.maxSeconds`                                           | 30                                                                                            | 30 to 300                                           | Longest song asked for a video project (the song is the shorter of the video length and this)                                                                         |
| `media.perUserAtOnce`                                              | 1                                                                                             | 1 to 5                                              | Media jobs one user may run at once                                                                                                                                   |
| `media.paygFinalizeRetryBaseDelayMs` / `MaxDelayMs` / `MaxPending` | 2,000 / 300,000 / 5,000                                                                       | 500 to 60,000 / 5,000 to 3,600,000 / 100 to 100,000 | Retry of a settle that failed; waiting settles are kept in the service's own table `payg_pending_finalizes` (see the runbook). Same keys exist as `chat.` and `file.` |

Removed on 2026-12-24 because nothing read them: `media.marginPercent` and the nine `media.vendorTools.*` switches. The real ones are `auth.mediaMarginBps` and the `chat.vendor*` settings.
margin is `auth.mediaMarginBps`; the real vendor tool switches are `chat.vendor*` below.

## Margin (auth-service)

| Key                   | Default | Range       | Meaning                                                                                                                 |
| --------------------- | ------- | ----------- | ----------------------------------------------------------------------------------------------------------------------- |
| `auth.mediaMarginBps` | 2,000   | 0 to 10,000 | Margin in basis points (2,000 is 20%), for pictures, filmed video and music only. Dangerous: it changes what users pay. |

## Vendor tools (`chat.vendor*`, chat-service)

| Key                                   | Default | Range           | Meaning                                |
| ------------------------------------- | ------- | --------------- | -------------------------------------- |
| `chat.vendorToolsEnabled`             | on      |                 | Master switch                          |
| `chat.vendorToolsFreePlanEnabled`     | **off** |                 | Free plan gets vendor tools only if on |
| `chat.vendorWebSearchEnabled`         | on      |                 | Vendor web search                      |
| `chat.vendorCodeExecutionEnabled`     | on      |                 | Vendor code runs                       |
| `chat.vendorWebSearchesPerAnswer`     | 3       | 1 to 20         | Searches in one answer                 |
| `chat.vendorCodeRunsPerAnswer`        | 2       | 1 to 10         | Code runs in one answer                |
| `chat.vendorToolResultTokensPerUse`   | 6,000   | 500 to 30,000   | Tokens a tool result may add per use   |
| `chat.vendorToolMaxSources`           | 8       | 1 to 20         | Sources kept                           |
| `chat.vendorWebFetchMaxContentTokens` | 10,000  | 1,000 to 50,000 | Page content a fetch may add           |

Rates per use are not settings; they are price rows in the routing seed (search: Anthropic and OpenAI 10,000, Grok 5,000, Gemini
14,000 micro-USD; code: Anthropic 4,167, OpenAI 30,000 per session, Grok 5,000, Gemini 0). The hold is the maximum uses times the rate.
A model with no rate is not offered the tool.

## Video composing (`file.compose.*`, file-service, group "Video composing")

| Key                    | Default | Range          | Meaning                                                      |
| ---------------------- | ------- | -------------- | ------------------------------------------------------------ |
| `file.compose.enabled` | **off** |                | Without it no scene is composed and a project cannot be made |
| `maxConcurrent`        | 1       | 1 to 2         | Renders at once (one render at a time is the safe default)   |
| `maxConcurrentPerUser` | 1       | 1 to 3         |                                                              |
| `maxWaiting`           | 20      | 0 to 200       | Jobs allowed to wait                                         |
| `maxWaitMs`            | 600,000 | 0 to 1,800,000 | How long one waits before "busy"                             |
| `yieldToShortMs`       | 30,000  | 0 to 120,000   | Short jobs may pass a long one                               |
| `yieldPollMs`          | 500     | 100 to 5,000   | How often a waiting render looks for short jobs              |

The convert worker receives its own limits with each job (`packages/shared-convert`): `convert.assemble.*` (enabled on, `maxClips` 12,
`maxOutputSeconds` 60, `maxCaptions` 200, `maxCaptionChars` 80, `maxFadeMs` 1,000, `musicPercent` 30, `duckRatio` 8,
`loudnessTargetLufs` 16, `videoCrf` 20) and `convert.motion.*` (enabled on, `maxScenes` 20, `maxSeconds` 60, `maxSceneSeconds` 20,
`maxPictures` 12, `maxLayersPerScene` 24, `maxTextPerScene` 280, `maxFps` 30, `maxAnimatedSeconds` 3, `maxPipeBytes` 24 MB,
`renderTimeoutSeconds` 300, `musicPercent` 18). Real render time and peak memory against these numbers are **not measured yet**.

## Reading speech (`file.stt.*`, file-service, group "Speech to text")

| Key                                                      | Default                                                                    | Range             | Meaning                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `file.stt.providerOrder`                                 | `gemini-groq-openai`                                                       | six orderings     | Order of providers; only those with a connector and a price run                                                                                                                                                                                                                                                                                                          |
| `hintsEnabled`                                           | on                                                                         |                   | Send context hints                                                                                                                                                                                                                                                                                                                                                       |
| `contextMaxChars`                                        | 600                                                                        | 0 to 2,000        |                                                                                                                                                                                                                                                                                                                                                                          |
| `normalizeAudio`                                         | on                                                                         |                   |                                                                                                                                                                                                                                                                                                                                                                          |
| `hardLanguageSet`                                        | the dialect-heavy set                                                      |                   | Languages that go to the stronger model                                                                                                                                                                                                                                                                                                                                  |
| `hardLanguageModel`, `easyLanguageModel`, `recheckModel` | `gemini-3.1-flash-lite`, `gemini-2.5-flash-lite`, `gemini-3-flash-preview` | model ids         | Each has an audio price row. `gemini-2.5-flash` (the old hard and re-check default) is rerouted by Google since 2026-12-01. Migration `20261224210000_stt_models_follow_current_defaults` moves a row that is still the untouched seed; an admin's own value stays. The defaults are read by the shutdown guard ([vendor-shutdowns](../11-runbooks/vendor-shutdowns.md)) |
| `recheckEnabled`                                         | on                                                                         |                   | Second look at risky text                                                                                                                                                                                                                                                                                                                                                |
| `recheckMaxPerJob`                                       | 1                                                                          |                   |                                                                                                                                                                                                                                                                                                                                                                          |
| `riskThreshold`                                          | 0.35                                                                       |                   |                                                                                                                                                                                                                                                                                                                                                                          |
| `providerTimeoutMs`                                      | 120,000                                                                    | 10,000 to 600,000 |                                                                                                                                                                                                                                                                                                                                                                          |
| `maxProviderCalls`                                       | 4                                                                          | 1 to 8            | Calls for one file                                                                                                                                                                                                                                                                                                                                                       |
| `callsPerCandidate`                                      | 2                                                                          | 1 to 3            |                                                                                                                                                                                                                                                                                                                                                                          |
| `rateLimitBackoffMs`                                     | 2,000                                                                      | 0 to 30,000       |                                                                                                                                                                                                                                                                                                                                                                          |
| `refusedProviderCooldownMs`                              | 60,000                                                                     | 0 to 3,600,000    |                                                                                                                                                                                                                                                                                                                                                                          |
| `maxAudioBytes`                                          | 12 MiB                                                                     | 1 MiB to 12 MiB   |                                                                                                                                                                                                                                                                                                                                                                          |

The first transcription models named in the provider list are Gemini `gemini-transcribe-1`, Groq `whisper-large-v3-turbo` and OpenAI `gpt-transcribe`.
