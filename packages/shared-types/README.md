## Security Watchdog admin permission (2026-12-05)

`Permission.ADMIN_SECURITY_WATCHDOG_MANAGE` (`src/enums/permission.enum.ts`) gates
`apps/claw-security-watchdog`'s own admin-settings write endpoints (model-role config, auto-action
confirmation). An `ADMIN`-role token is let through before any entitlements lookup, same as every
other `PermissionGuard` — this permission only matters for a non-admin role explicitly granted it.
The read-only frontend dashboard (`apps/claw-frontend/src/app/(portal)/admin/security/watchdog/`) is
gated on the separate, broader `Permission.ADMIN_SYSTEM_VIEW` instead (see that app's `CLAUDE.md`).

## Highlight Studio contracts (2026-11-29)

The shared half of Highlight Studio (live-service `highlights` module, routes `/api/v1/highlights`).

- **Enums** (`src/enums/highlight-*.enum.ts`): job, stage, stage status, pause reason, aspect, rendition
  aspect, visibility, category and category pack, clip, rendition, publication, YouTube account status and
  availability, `HighlightErrorCode` (every stable code, translated client-side), SSE `HighlightEventType`,
  activity kind, agreement, boundary quality, verification status, moderation flag, media kind and
  disposition, and `HighlightModelApiStyle` (platform model chains).
- **Wire types** (`src/types/highlight-*.type.ts`): REST requests and responses (probe, estimate, jobs,
  clips, media tokens, publications, YouTube accounts, config, admin), the versioned policy shape
  (`HighlightPolicyConfig`, `HighlightPlanPolicy`) and the SSE frames (`HighlightStreamEvent`). Money is an
  integer number of micro-USD; offsets are integer milliseconds.
- **A check we could not make (2026-12-25):** `HighlightErrorCode.HIGHLIGHT_MODEL_CHECK_UNAVAILABLE` is a 503,
  used when a service of ours does not answer while a model pick is checked.
- **Paid fetch admin card (ADR-302):** `HighlightSourceFetchTestStatus` (the result of the admin "Test" button),
  `HighlightSourceFetchQuality` (360/480/720/1080) and the `HighlightAdminSourceFetch*` view and update types. The
  key is write-only: no type here carries it back, only whether one is saved.
- **Quality wave (ADR-303, 2026-12-13):** `HighlightPlatformModelChains` gains the optional `speech` (whole video) and
  `speechClip` (chosen clips re-heard) chains, and the policy the optional `candidatesPerClip` and `maxCandidates`
  (shortlist size). Maybe clips: `HighlightMaybeView`, `HighlightMaybeListResponse` (`GET jobs/:id/maybes`, with the
  pick price and the approved maximum a pick needs) and `HighlightPickMaybeRequest` (an optional raised
  `approvedMaxMicroUsd`). All are optional additions: an older reader ignores them.
- **Billing:** `PaygSurface.HIGHLIGHT_STUDIO` is a fixed price (source minutes and renditions);
  `PaygSurface.HIGHLIGHT_MODELS` is token-priced (the user's picks). Neither is free-allowance eligible.
- **RBAC:** `Permission.HIGHLIGHTS_USE` (every user) and `Permission.ADMIN_HIGHLIGHTS_MANAGE` (admin).
- **Events:** `highlight.job_finished` (`HighlightJobFinishedPayload`) and
  `highlight.publication_finished` (`HighlightPublicationFinishedPayload`): ids, status and counts only.
- **Notification kinds:** `HIGHLIGHTS_READY`, `HIGHLIGHTS_FAILED`, `YOUTUBE_REAUTH_REQUIRED`
  (`HighlightNotificationParams`: a ready count, plus `availableUntil` on `HIGHLIGHTS_READY`, never a title
  or any other text; the email and in-app copy is fixed; `HIGHLIGHTS_FAILED` is sent only for FAILED).
- **Result retention (ADR-249):** the optional policy value `resultRetentionHours` (default 2),
  `resultRetentionHours` on the estimate and job detail, `resultsExpired` on every job summary and the error
  code `HIGHLIGHT_RESULTS_EXPIRED`. `clipRetentionDays` no longer sets any new deadline.
- **Feature gate:** `HIGHLIGHTS_USE` never opens the feature alone; the live-service policy does, on the
  server. `featureEnabled: false` or `killSwitch` blocks new work (probe, estimate, create, resume,
  re-render, publish) and stops running jobs, while a user's own job reads, clip downloads and deletes stay
  allowed; `plans[slug].enabled: false` blocks creating new jobs only; `GET /highlights/config` always
  works (lead decisions 2026-11-29). The frontend shows the nav only with `HIGHLIGHTS_USE` and
  `config.featureAvailable`, and the create form only with `planAllowed`.
- **Uploads and billing errors:** `HighlightPublicationView.isAutomatic` marks an auto-upload (always
  private, its visibility never changes here). `HIGHLIGHT_BILLING_UNAVAILABLE` means the credit meter could not
  answer: nothing was charged and the work is retried.
- **Daily tokens ([ADR-257](../../docs/13-adr/adr-257-highlight-jobs-use-the-daily-token-allowance.md)):**
  `HighlightPauseReason.TOKENS` (the user's token allowance has no room; the status stays `PAUSED_CREDITS`),
  `HIGHLIGHT_DAILY_TOKENS_EXHAUSTED` (409 on estimate, create and resume) and the optional
  `HighlightEstimateResponse.dailyTokensEstimate` (a figure, never a price).
- **YouTube consent and speech payer:** `HIGHLIGHT_YOUTUBE_CONSENT_VERSION` (sent by the frontend,
  required by live-service) and `TranscribeChunkPayer` (`live-intelligence`, `highlight-studio`: the
  file-service `transcribe-chunk` payer label both services use).

## Audio input fields (2026-11-29)

`ModelCostRates.audioInputPerMillionMicroUsd` (optional; absent = the input rate),
`TokenUsage.audioPromptTokens` (subset of the prompt) and `RawTokenBreakdown.audioInputTokens` (disjoint
from `inputTokens`). All optional, so older callers and rows are unchanged.

## Which app made the call (ADR-238, 2026-11-30)

`ClientSurface` is `WEB`, `VSCODE`, `CLI` or `UNKNOWN` (`resolveClientSurface` turns anything else into `UNKNOWN`,
never `WEB`). It rides the access token, usage rows, message events, sign-in events (`UserLoginPayload`,
`UserLogoutPayload`) and the admin usage-by-app types. It is for reporting only: never use it to allow, limit or price.

## Cached audio fields (2026-11-30)

`TokenUsage.cachedAudioPromptTokens` (part of both the cached and the audio count),
`RawTokenBreakdown.cachedAudioInputTokens` (disjoint) and `ModelCostRates.cachedAudioInputPerMillionMicroUsd`
(optional; absent = the cached input rate). All optional: a producer that omits them behaves as before.

## Feature access, price tiers and Live limits (2026-11-30)

- `src/feature-access/`: `ProductFeature`, `FeatureAccessState` (`ENABLED`, `LOCKED`, `HIDDEN`),
  `resolveFeatureAccess` and its denial and error codes, shared by every service and the web app (ADR-242).
  A missing plan state means hidden.
- `RoutingRefusalCode` gains `PRIVACY_FIRST_NO_LOCAL_MODEL`; token usage and rate types carry the long-prompt
  tier fields; the Highlight and Live policy types gain the Free daily budget, probes per day, per-plan Live
  limits and the YouTube app states (the new policy keys are optional: an older image rejects them).

## Highlight policy switches added later (2026-12-01)

`HighlightPolicyAddedSwitches` carries switches added after policy version 1. `wordTimingEnabled` (ADR-247) counts
as on when absent. A saved policy that holds it is refused by an older image, so roll the policy back first.

## Highlight file source, plan limits and replaced judges (2026-12-02)

- `HighlightSourceKind` and `HighlightUploadStatus` (enums) and the upload request and response types in
  `highlight-upload.type.ts` serve the video-file source (ADR-254). New error codes were added to
  `HighlightErrorCode`; the frontend maps every code to a translated string.
- `HighlightErrorCode.HIGHLIGHT_UPLOAD_INFECTED` and `HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE` (ADR-259): an uploaded file is checked in the
  isolated worker (magic bytes, ClamAV, ffprobe). Infected = refused and deleted (the signature is never named);
  scanner unreachable for the whole retry window = refused, never accepted unscanned. Additive; translated in every locale.
- `HighlightPlanLimitsView` and `HighlightPlanLimitsResponse` are the public `GET /highlights/plans` contract
  (ADR-256): plan slug, `jobsPerMonth` (null = unlimited), per-day cap, longest video, clips, output height.
- `HighlightJobModelView.replacedFrom` (optional) names the pick a replacement judge stands in for (ADR-255).
- Policy additions are optional keys; an older image refuses a saved policy that holds one.
- `HighlightPolicyAddedSwitches.youtubeDownloadScopeEnabled` (absent = OFF, unlike the other added switches) asks for
  the experimental `youtube.download` permission at YouTube sign-in; `HighlightYoutubeAccountView.downloadScopeGranted`
  (optional) says whether a channel granted it. Nothing in ClawAI uses the permission yet (ADR-237 addendum).
- `HighlightErrorCode.HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED` (ADR-258): clips of a YouTube-link job upload only when the video
  belongs to the connected channel; the frontend maps it to a translated message.
- `HighlightErrorCode.HIGHLIGHT_YOUTUBE_OWNERSHIP_UNVERIFIED` (ADR-260): the ownership check could not be answered (Google
  unreachable or an error answer); additive, translated in every locale, never a refusal of the video itself.
  `HighlightYoutubeVideosResponse` / `HighlightYoutubeVideoView` (`GET /highlights/youtube/videos`) list a channel's own
  uploads for the wizard picker; `HighlightJobDetail.autoUploadNote` (optional) says why a creation-time auto-upload sent nothing.

- 2026-12-04 (ADR-272): `HighlightErrorCode.HIGHLIGHT_YOUTUBE_DOWNLOAD_DISABLED`, `MediaLinkFailureCode.DOWNLOAD_DISABLED`,
  the optional switch `youtubeDownloadEnabled` (absent = ON) and seven optional limit keys
  (`freeMaxOpenUploadBytesPerUser`, `freeUploadSharePercent`, `failedUploadRetentionHours`, `uploadsPerDayFloor`,
  `youtubeMaxAccountsPerUser`, `youtubeOpenPublicationsPerUser`, `maxSearchesPerJob`). Additive: an older live-service
  refuses a policy that names a new key, so set one only after the release settled.

- 2026-12-03: `HighlightErrorCode.HIGHLIGHT_UPLOAD_SPACE_LIMIT` and the optional policy key `maxOpenUploadBytesPerUser`
  (bytes of one user's open or waiting uploads, default 4 GiB). Additive: an older reader ignores the code, and an older
  live-service refuses a policy that names the key, so set a value only after the release settled.

- 2026-12-03: `UserAccessTokenPayload.mustChangePassword` (optional, present only while true) lets every service refuse an
  account that still has to change its password (ADR-265). Additive: an older reader ignores it.

- 2026-12-04: `MediaLinkFailureCode`, `MediaLinkCaptionSource` and the `MediaLink*` types are the contract between
  live-service (reads and fetches platform videos) and its callers, chat-service and research-service. Additive.
  A failed describe item may carry an optional `description` (captions could not be read): a caller never downloads or
  charges for such an item. An older caller ignores it; an older live-service never sends it.

## Highlight upload limits (2026-12-07)

`HighlightLimitsView` carries `maxSourceHeight` and `maxSourcePixels` so the browser can refuse a video before sending it (absent
from an older server). The policy gains the optional `partialUploadRetentionHours` (default 24): how long an unfinished upload with
at least one part waits for the rest ([ADR-254](../../docs/13-adr/adr-254-highlight-video-file-source.md)).

## Re-cuts, refunds, research notices and plugin events (2026-12-11)

All additive.

- Highlight re-cuts ([ADR-280](../../docs/13-adr/adr-280-a-highlight-clip-can-be-cut-again-and-a-job-with-no-clips-is-refunded.md)):
  `HighlightClipEditStatus`, `HighlightClipFraming`, the length and count limits in `highlight-clip-edit.constants.ts`,
  the `SQUARE` rendition shape (only a re-cut makes it) and three `HIGHLIGHT_CLIP_*` error codes.
  `HighlightRefundStatus` says whether a job with no clips was refunded.
- `DEEP_RESEARCH_READY` and `DEEP_RESEARCH_FAILED` notification kinds. No topic or web text travels with them.
- `DEEP_RESEARCH_EXPIRING` (2026-12-31): a finished report is close to its delete date. Sent once per job, no topic travels. auth-service must know a new kind before any service sends it: an older one refuses it.
- The `plugin.*` event payloads (`events/plugin-events.types.ts`, plugin-service to audit-service): ids, names, codes
  and counts only.
- Plugin OAuth: `CuratedOAuthSettings` (a public client, no secret), `PluginOAuthStartView` and two
  `PLUGIN_OAUTH_*` error codes.
- `Permission.ADMIN_SETTINGS_MANAGE` (admin): writes to a service's registry settings (ADR-295). Reading them needs the existing
  `ADMIN_SYSTEM_VIEW`.

## Highlight failure side (ADR-305, 2026-12-15)

`highlightFailureSideOf(code)` (`enums/highlight-failure-side.constants.ts`) says whether a Highlight failure is on the user's side (plan, credit, daily limit, their own video or link) or ours (`HighlightFailureSide`). Any code not listed is ours. Jobs carry `failureReasons` (`{stage, code, side, count}`; admins also see provider and model). New codes: `HIGHLIGHT_MODEL_REPLY_CUT_OFF`, `HIGHLIGHT_UNPAID_LIMIT_REACHED`.

- `highlight.job_failed` (`events/highlight-events.types.ts`, live-service to audit-service): a job that failed for an OUR-side reason; ids, codes, provider and model names and counts only, never prompts, URLs or provider text.

## Deep research surface (ADR-307)

`PaygSurface.DEEP_RESEARCH` is a fixed-price surface: it must be listed in the auth-service `FIXED_PRICE_SURFACES`, have a producer in `tools/__tests__/payg-surface-exhaustiveness.test.mjs` and a label in all 13 frontend locales.

## Notification audience (2026-12-17)

`UserNotificationRequestedPayload.audience` (`UserNotificationAudience.ADMINS`) tells every active admin instead of one user (send `userId: ''`). New kind `UserNotificationKind.SEARCH_PROVIDER_OUT_OF_CREDIT`.

`DeepResearchEvidence.size` (`DeepResearchJobSize`) is optional: chat-service reads it to choose the report length for the plan.

## Deep research budget purchase (ADR-311, 2026-12-18)

`DeepResearchPlanLimits` carries `deepResearchMaxCostMicroUsdPerJob`; the admission request takes `budgetMicroUsd`, the result and snapshot carry `maxCostMicroUsd` and the picker's `DeepResearchBudgetTerms`, the settle request takes `spentMicroUsd`, and `DeepResearchAdmissionReason.BUDGET_OUT_OF_RANGE` names the refusal. All new fields are optional so an older service keeps working.

`DeepResearchBudgetTerms.marginBps` is optional too (2026-12-30): screens no longer read the fee percentage, so a later release can stop sending it.

`deep-research-pricing` enums and types (2026-12-30) are the contracts of the coming price rule: policy version, eligibility reasons, quote lines, public and frozen terms, money view and pause states. Nothing sends them yet.

## Archive operations (ADR-312, 2026-12-22)

`ArchiveOperation*` enums describe what chat asks file-service to do with an archive and why it refused.
The password-count bound they share is an `invariant(security)` constant in `archive-operation.constants.ts`.

## Spaced scheduled publishing (ADR-313, 2026-12-22)

Publish requests take an optional `HighlightPublishSchedule` (start, gap, per-clip times) and publication views carry
`publishAt`. The policy adds four `youtubeSchedule*` limits and `HighlightErrorCode` six `HIGHLIGHT_SCHEDULE_*` codes.

## TikTok publishing (ADR-314, 2026-12-22)

`types/highlight-tiktok.type.ts` is the whole wire contract of Highlight Studio's TikTok posting: accounts, sign-in,
creator info with its limits, the create request, the post view and the admin app. Enums:
`HighlightTiktokPostStatus`, `HighlightTiktokPrivacy` (no default). Constants: `HIGHLIGHT_TIKTOK_CONSENT_VERSION` and
`HIGHLIGHT_TIKTOK_TITLE_MAX_CHARS`. The policy adds twelve `tiktok*` limits and `HighlightErrorCode` the
`HIGHLIGHT_TIKTOK_*` codes. Account status, app state and availability reuse the `HighlightYoutube*` enums.

## Link and attachment hand-back (ADR-315, 2026-12-22)

`DeliverFileRequest` and `DeliverFileResponse` are what chat-service and file-service exchange to hand a linked or owned
file back in a `LinkFileFormat`. Only `DELIVERED` carries a file and only `RENDER_NEEDED` carries text to lay out; every
other `LinkFileResultCode` is an honest refusal the chat reply explains.

## Platform connections (ADR-324)

`types/plugin-connections.type.ts` holds what plugin-service answers and the frontend and chat-service read: `ConnectionView`
and `ConnectionToolView` (one platform for one user, never a credential), `PluginConnectionPermission` (ask, always, never),
`InstallToolsOutcome` (how reading a platform's tools ended) and `PlatformPublishResult` (the admin's bulk publish run).
`types/plugin-installs.type.ts` holds the shape of one installed plugin.

## What a user asked of a video (2026-12-24)

`events/media-intent-payloads.types.ts` is the part of a routed message that says what the user wants from a video: length,
shape, height, style, drawn or filmed, voice, music and the picture or file to start from. Every field is optional; the
administrator's defaults fill the rest. The highlight policy adds `providerWordMinMatchPercent` (default 80).

`HighlightErrorCode.HIGHLIGHT_PLAN_USAGE_LIMIT_REACHED` (2026-12-24, REQ-QUOTA-001): a Highlight job is refused at the plan's
monthly usage limit, apart from a used-up token window.

Since 2026-12-25 `AdminUserPlanOverview` may carry `terms` (`AdminUserPlanTerms`): what the price version a user is on gives each
month, credit and money limit, in micro-USD as text. It is for admin screens only; a user never receives the money limit.

## Where a memory's text came from (2026-12-25)

`MemoryTextOrigin` (`enums/memory-text-origin.enum.ts`): `OWN` is the user's own words, `OUTSIDE` is text from a file, page or
app. `RetrievalMemoryItem.textOrigin` is optional; absent or null means not known, which is not the same as `OWN`.
`message.created` may carry `attachedAppTurn`: the message hands the work to an attached app, so routing
starts no image or file maker. Absent means false, so an older publisher changes nothing.
`InternalSubscriptionStatus` (2026-12-25): `cancelAtPeriodEnd` (the customer cancelled), `currentPeriodEnd` (the paid
end, without grace) and `gatewayRenews` (the gateway may still collect).
`PaygSurface.RESEARCH`: one web search or page read, held from bought credit only past the monthly money limit.

## Hand refunds of bought credit (2026-12-25)

`BillingErrorCode.REFUND_EXCEEDS_UNSPENT_CREDIT` (the refusal carries `max`, in the payment's minor units) and
`REFUND_CREDIT_BALANCE_UNAVAILABLE` (nothing is refunded when the balance cannot be read).

`BillingErrorCode.PLAN_CHANGE_INTERVAL_MISMATCH`: an upgrade asked for a different billing period than the running one.

`BillingErrorCode.REFUND_OUTCOME_UNKNOWN` and `REFUND_CHECK_GATEWAY_DASHBOARD`: the gateway did not answer a refund, so
it may have happened. `REFUND_IN_PROGRESS`: another refund of the payment has a call open. The first is PayPal (asking again for the same amount is safe), the second Paymob (check there first).

`REFUND_NOT_UNKNOWN` and `REFUND_REFERENCE_IN_USE`: refusals of the admin action that records what became of an
unanswered refund.
`UserNotificationKind.HIGHLIGHT_SOURCE_FETCH_LIMITED`: to every admin, when the paid fetch service refuses the plan.

## Deep research price rule fence (2026-12-30)

`research.deep_job.priced_sources_ready` is the sources-ready event of a job under a price rule above 1. A service that
does not run that rule has no queue for it. The deep research job types carry the price rule number as an optional field.
