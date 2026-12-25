# Highlight Studio in the frontend

Built 2026-11-29 and 2026-11-30, tested with component, hook and utility tests, and on 2026-11-30 driven headless
against the local stack with real jobs at 1440, 768 and 390 px and in Arabic
([QA record](../qa-evidence/2026-11-30-highlight-real-video.md)). The feature is seeded off. Decision: [ADR-237](../13-adr/adr-237-highlight-studio.md). Backend:
[service-guide-live](../04-backend/service-guide-live.md).

## Routes

| Route                          | What it is                                                           |
| ------------------------------ | -------------------------------------------------------------------- |
| `/highlights`                  | The user's jobs, and the YouTube connection panel (`?panel=youtube`) |
| `/highlights/new`              | The four-step wizard: link or file, models, clips, price and start   |
| `/highlights/[jobId]`          | Progress, research notes, clips, uploads, resume and delete          |
| `/highlights/youtube/callback` | Google's redirect target; posts `code` and `state` once              |
| `/admin/highlights`            | Two tabs: Overview and settings, and Jobs (paged list of every job)  |

Wire types and enums come from `@claw/shared-types`; API calls are in `repositories/highlights/*`; copy is one file per
locale in `lib/i18n/locales/highlights/`, typed by `HighlightsLocaleTranslation`.

The public page is `/features/highlight-studio` (marketing, 13 locales, the same for everyone whatever their access).
`/highlights` links to it ("How Highlight Studio works", `aboutHref`, in the app's language); a signed-out visitor who
presses the page's "Open Highlight Studio" is asked to sign in. Its pictures are retaken with
[this guide](../features/highlight-studio/marketing-screenshots.md): retake them when a pictured screen changes, and
re-check the claims table in [flagship features, section 18](../02-business-product/flagship-features.md) when a limit,
the money wording or YouTube upload changes.

## Gates

Navigation and new work follow [product-feature access](feature-access.md) (role, plan state and the platform
switch); the create form also needs `planAllowed`. `/highlights` has no route permission: a user's own jobs,
downloads and deletes stay visible when new work is blocked, and resume, upload, retry, visibility and YouTube
connect are hidden. The admin entry never depends on the switch. The YouTube card reads "coming soon" while the
Google app is not configured.

## Plan limits are read live (ADR-256, 2026-12-02)

Every Highlight limit of every plan is admin policy, so no screen writes one into its copy. Three surfaces read the live
policy through live-service's public route `GET /api/v1/highlights/plans` (plan slug, `jobsPerMonth` where `null` is
unlimited, `jobsPerDay`, `maxSourceSeconds`, `maxClips`, `maxOutputHeight`, `concurrentJobs`; no prices):

| Surface                                           | How it reads                                                                                                                    | If the data is missing                                                      |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `/features/highlight-studio` (per-plan section)   | server, `fetchPublicHighlightPlanLimits` (`lib/highlights/public-highlight-plans-api.ts`, `LIVE_SERVICE_URL`, `revalidate: 60`) | the section and its navigation entry are not drawn at all                   |
| `/pricing` plan cards (one line per plan)         | the same server helper, passed to `PricingSection` as `highlightPlanLimits`, matched to the card by plan slug                   | no line on that card                                                        |
| `/highlights` header and `/highlights/new` step 1 | `GET /highlights/config` (own numbers, already loaded) plus, only after "Compare plans" is opened, `GET /highlights/plans`      | the limits block needs the config; the comparison shows an error with Retry |

- **No invented numbers, no long cache.** A missing `LIVE_SERVICE_URL`, an unreachable service, a 503, a body that is not
  the contract or a list with no usable row is `null` (`parseHighlightPlanLimits` drops a bad row, never repairs it, and
  drops a disabled plan). Next does not store a failed answer, and a good one lives for 60 seconds.
- **The copy writes no policy number.** `highlight-studio-marketing-no-plan-numbers.test.ts` fails on a number before a
  jobs, minutes or clips word in any of the 13 files (and the SEO copy), and on a bare 10, 20, 30, 40, 60, 75, 80, 120,
  150, 240 or 300. "Up to your plan's limit" replaces "up to 30".
- **Formatting is `Intl`, never hand-built** (`utilities/highlight-plan-limits.utility.ts`): numbers with
  `Intl.NumberFormat`, the longest video from the unit formats of the language ("30 min", "1 hr 15 min"; seconds are
  rounded down to whole minutes, so a limit is never promised longer than it is), counted phrases through `pluralText`
  (`countedHighlightPhrase` hands it the `Intl`-formatted count), and "1080p" as a product term with Latin digits.
- **Words** are the `highlightPlans` namespace (`lib/i18n/locales/highlight-plans/<locale>.ts`, typed by
  `HighlightPlansLocaleTranslation`), not `highlights/*.ts`. The two old strings `highlights.wizard.limitSource` and
  `limitMonthly` are no longer used by any screen.
- **Plan names** are the pricing page's own (the public catalog, `fetchPublicPricingCatalog`; in the app
  `publicPricingRepository`). A slug the catalog does not name reads as its capitalized slug.
- **The in-app block** (`HighlightPlanLimits`) says "X of N Highlight jobs used this month" (or "no monthly limit"), the
  longest video, clips per job and the daily cap. The disclosure fetches nothing until opened, marks the caller's plan
  by `entitlements.plan.slug` (a plan with no row, such as a trial or admin plan, marks nobody) with the words "Your
  plan", and links to `/plan`.
- Layout is logical (`text-start`, `me-*`, `-ms-*`, `<bdi>` around every figure); the plans table scrolls inside a
  `ScrollRegion`, the marketing cards are the editorial `__cards` grid (1, 2, 3 columns).

## Video file as the source (ADR-254, 2026-12-02)

Step 1 has two tabs: "Video link" (as before) and "Upload a file", so YouTube's block of our server stops mattering.

- **The file tab** (`HighlightUploadPanel`): a picker and a drop zone for mp4, mov, webm and mkv, the plan's longest
  video and the largest file shown before and after choosing (from `limits.maxSourceSeconds` and
  `limits.maxUploadBytes`, then the server's answer), progress with speed and time left (the shared
  `UploadProgressIndicator`), Pause, Resume, Stop (asks first), Try again and "Choose another file". The tab is hidden when
  `limits.fileSourceEnabled` is false.
- **How it sends** (`useHighlightUpload`): `POST /highlights/uploads` with the size and the extension (**the file name is
  never sent**), then raw parts of the size the server names (`chunkBytes`, 4 MiB) with `postRaw`, each tried up to four
  times with backoff, then complete and a poll of the status (at most 600 one-second polls). A server that is
  restarting (502, 503, 504 or no answer) gets more: up to 40 tries within 5 minutes, then the upload stops with its
  message and can be resumed. A stopped upload resumes
  from `receivedChunks`; a refusal by the server (wrong part, closed or unknown upload) is not asked again; a file the
  check refused offers no retry. Sizes and extension are checked in the browser first, and the server checks again.
  The progress bar shows 0% as soon as the sending starts, before the first part has finished.
  An upload a job was made from is forgotten as soon as the job is created (creating a job reloads only the job list
  and the limits, never the estimate asked with the used source token). While the checked file waits, the 10-minute source
  token is renewed a minute before it ends; if the file is gone the step says so.
- **Checked before sending (2026-12-07).** `runHighlightPreflight` refuses what the server would refuse (signature,
  length with the server's tolerance, video track, smaller side, pixels) with the file's value and the limit, before
  `createUpload`. A value it cannot read does not block.
- **Outside the page (2026-12-07).** `highlightUploadManager` (File, abort, Web Lock) and
  `stores/highlight-upload.store.ts` (state); `useHighlightUpload` is only the page's view. `HighlightUploadWidget`
  (portal shell, hidden on `/highlights/new`) and `HighlightResumePrompt` (after a reload: Continue, Later, Discard).
  Record in `localStorage` (`claw-highlight-upload`), file handle in IndexedDB where the browser has one; both removed
  on dispose and sign-out. A partly received upload is kept 24 hours (`partialUploadRetentionHours`). Browsers cannot
  upload while closed, may ask again for file permission, and throttle timers in background tabs (parts are sent on
  each answer, so sending continues). A kept upload of a failed job is held by the page only and never cancelled.
- **Move and shrink (2026-12-07).** The widget starts under the top bar. The user drags it anywhere (its body, or the
  four-arrow button, which also takes the arrow keys) and "Minimize" turns it into a round percent button that drags the
  same way and opens on a press. `useFloatingPanel` keeps the place and size in `localStorage`
  (`claw-highlight-upload-widget`) and always shows it inside the screen. It sits above the mobile bottom navigation
  (`z-50`); dialogs stay above it.
- **Result.** A checked file is shown like a checked link (`platform` reads "Uploaded file", no title) and its token
  feeds the same estimate, rights and start. `useHighlightSourceStep` keeps one answer per tab and only the chosen
  tab's counts.
- **"Upload the file instead".** When the link check fails with `HIGHLIGHT_SOURCE_SERVER_BLOCKED` or
  `HIGHLIGHT_SOURCE_TIMEOUT` (`HIGHLIGHT_UPLOAD_INSTEAD_CODES`), a button under the error switches to the file tab.
  Other link failures (not found, private, geo) do not show it: another file would not change them.
- **Errors** about a file use `highlights.upload.errors.*` (`HIGHLIGHT_UPLOAD_ERROR_KEYS`: unsupported, unreadable,
  incomplete, too long with the plan's minutes, too big, another upload running); the new codes
  `HIGHLIGHT_FILE_SOURCE_DISABLED`, `HIGHLIGHT_DAILY_UPLOAD_LIMIT`, `HIGHLIGHT_UPLOAD_SPACE_LIMIT`, `HIGHLIGHT_UPLOAD_CHUNK_INVALID` and
  `HIGHLIGHT_UPLOAD_INCOMPLETE` are in the ordinary error map. ADR-259: the "checking" step now reads "Checking the file for
  safety" (the isolated worker scans the file, so it can take longer, and the client waits up to 60 minutes, plus 20 per extra scan window above 2 GiB);
  `HIGHLIGHT_UPLOAD_INFECTED` ("blocked because it did not pass the safety scan"; `isHighlightUploadRefusal`: refused for good)
  and `HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE` ("we could not scan the file right now, try again in a few minutes"; not a refusal of
  the file, the user picks it again later) are in the same map, in all 13 locales.
- **Jobs from a file** read "Uploaded file" instead of a platform in the list (`job.sourceKind`), have no watch link
  (`watchUrl` is empty and nothing in the app links `watchUrl`), and the job page never shows a file name.
- **Admin:** the policy page has the switch "Allow users to start a job from an uploaded video file" (absent shows as
  on, saved only when touched) and the field "Largest uploaded video file (MiB)" (written only when typed).
- Specs: `hooks/highlights/__tests__/use-highlight-upload.test.tsx`, `use-highlight-source-step.test.tsx`,
  `components/highlights/__tests__/highlight-source-upload.test.tsx`.

## Clips

A clip always offers download, title, description and one comma-separated tags string, each with a copy button. Only a
URL under `/api/v1/highlights/media/` is played or downloaded (`resolveHighlightMediaUrl`), one player at a time.
Model, research and server text is rendered as text with a resolved direction, never HTML.

The judges list is searched like the chat picker (2026-12-02): every typed word must appear in the model's name, id, provider key or provider heading, so "ollama" lists that provider's models (`buildParallelModelRows`, shared with Compare). Rows the plan excludes are dimmed with "Not on your plan" and cannot be ticked; the cost band shows beside the name. Chat's "credit would pay" dimming is not drawn here on purpose: a Free job's judges are paid by ClawAI and a paid job is charged per call.

"Best first" sorts by the server's rank, which follows the score (2026-11-30). Model names (the pick chips, "Judged
by", each judge's vote and a refused pick) are shown without the catalog's `models/` prefix (`highlightModelName`).

## Maybe clips (2026-12-13)

Under the clips grid, `HighlightMaybeSection` lists the moments the judges rated below the quality bar (`GET
/highlights/jobs/:id/maybes`), best first, each with category, score, range, the judges' reason (plain text) and the price of
making it. Only a finished job (COMPLETED or COMPLETED_PARTIAL) for a user who may start new work reads the list; a section with
no maybes is not drawn. **Make this clip** opens a confirm dialog with the price and, when the job's approved maximum is too
low, the raised maximum the pick will set (`highlightMaybeConfirmText`, `highlightMaybePickBody`); confirming calls `POST
/highlights/jobs/:id/maybes/:candidateId/pick` (`useHighlightMaybes`). The job then runs again: the picked clip appears in the
grid with its normal pending badge, the other picks stay off ("wait until the clip being made is ready"), and the list is read
again when the job finishes. A refusal shows the repo's translated error (`highlightRequestErrorMessage`, fallback
`highlights.maybe.error`). Copy is `highlights.maybe.*` in 13 locales. The admin policy form has the `candidatesPerClip` and
`maxCandidates` fields.

## Cut a clip again (ADR-280, 2026-12-11)

While `editableUntil` is set and new work is allowed, a clip card offers **Trim or reshape**: start and end (`83`,
`1:23` or `1:02:03.5`), shape (9:16, 1:1, 16:9), framing (fill the frame, or show the whole picture) and burned-in
captions. `checkHighlightRecut` mirrors the server's rules next to the field. While it renders, the card says so and
the clips are polled; a failure shows the translated reason. The newest version of each shape is the one shown.

## How long results last (ADR-249)

Owner rule: results can be downloaded for 4 hours after the job finishes (2 until 2026-12-02; the app reads the hours from the server), then they are deleted and must be generated
and paid for again. The hours come from the server (`resultRetentionHours` on the estimate and the job); never write
a number into the app's strings.

- **Price step:** `HighlightRetentionNotice` sits above the Start button (`highlights.retention.notice`, plural).
  A running job shows the same notice.
- **Ended job:** `HighlightResultsPanel` shows the exact local deadline (with its time zone) and the time left,
  rounded down (`utilities/highlight-deadline.utility.ts`). The job list rows show the same, or "Results deleted".
  A failed job whose clips all failed to render has no results and shows no deadline (`countMadeHighlightClips`).
- **Expired:** the panel explains what was deleted and links to a new job; the clip grid is not drawn.
- **The browser never declares a deletion.** At its deadline `useHighlightResultsDeadline` reads the job again
  (bounded, every 10 s) until the server says `resultsExpired`, so a wrong clock claims nothing. A download refused
  with `HIGHLIGHT_RESULTS_EXPIRED` reloads the job too.
- The status frame of the stream carries no deadline: an ending frame reloads the job.
- **Bell:** `HIGHLIGHTS_READY` with `params.availableUntil` uses `deadlineBody` (local time); an older notice without
  it keeps `body`.
- Specs: `components/highlights/__tests__/highlight-results-deadline.test.tsx`.

## YouTube upload

- **Live streams tab (2026-12-05).** The picker has a second tab for finished live broadcasts
  (`GET /highlights/youtube/live-streams`), with its own loading, empty, "live streaming not enabled", error and paging
  states. Closing the picker removes both lists from the browser's cache (`useDropYoutubeVideosOnClose`).

- Offered only when `youtubeUpload === AVAILABLE`. For a YouTube link the server answers `AVAILABLE` only with a connected
  channel (ADR-258, ADR-260) and proves the video is on it when the job finishes; with no channel it stays
  `SOURCE_IS_YOUTUBE`. If the video is not on the channel, nothing is uploaded and the finished job page shows the "not on
  your channel" sentence (`autoUploadNote`).
- **Pick one of my YouTube videos (ADR-260).** Step 1 of the wizard offers it to a user with a connected channel: the
  channel's own uploads as text rows (title, length, no image) and an "Open in YouTube Studio" link per row (to download the
  original and use the upload tab when YouTube blocks our server). Choosing one fills the link field and runs the normal
  link check. Nothing is stored; the list is read from YouTube only while it is open.
- Made for kids, paid promotion and altered content have no default. The rights tick belongs to one checked link and is
  never saved. The connect button sends `HIGHLIGHT_YOUTUBE_CONSENT_VERSION` from `@claw/shared-types`.
- **Visibility of automatic uploads (ADR-270, replaces "always private").** The wizard offers Private, Unlisted and
  Public (`HighlightUploadFields isAutomatic`), starting at Private, with a hint under it; Public adds a warning that
  anyone can watch the clips before the user has checked them (both are the select's accessible description). Only the
  best clips that pass every check are uploaded, at most 5. Without auto upload the request says `PRIVATE`. A row with
  `isAutomatic` reads "Automatic upload: <visibility>" and offers no change.
- An upload row offers **Retry** only without a `videoId` (the server never sends a video twice), and **Cancel** only
  below 100% (`HIGHLIGHT_UPLOAD_ALL_SENT_PERCENT`: from there the server answers 409). Every action, also a refused one,
  reloads the clips, so a stale row corrects itself (`canRetryHighlightPublication`, `canCancelHighlightPublication`,
  `canChangeHighlightVisibility`).

## Money and pauses

- A job that made no clips carries `refund`; the list row and the job page then say the money was returned, with the
  amount, or that it is on its way (ADR-280).
- Spend is `walletChargeMicroUsd` only (`highlightWalletMessage`), four digits like the credit history: charged,
  "covered by ClawAI" (nothing approved and ClawAI pays the models), "nothing from your wallet", or "unavailable"
  when it cannot be read. `chargedMicroUsd` is the amount counted against the approval and is never shown to a user;
  the admin list labels it "Counted toward approval". The finished notification carries no amount.
- A Free estimate shows no price and no approval field; Start sends an approval of 0
  (`isHighlightFullyCovered`).
- A `CREDITS` pause is the wallet only: the panel says credit is needed and links to billing. A used-up token allowance is
  its own reason, `TOKENS` ([ADR-257](../13-adr/adr-257-highlight-jobs-use-the-daily-token-allowance.md)): the panel says
  the day's AI tokens are used, that nothing is lost, links to `/plan` ("See plans") and offers Resume **without an amount**
  (the approval is unchanged). `highlightPauseMessageKey` picks the sentence. A Free job pauses only on `TOKENS`.
- A paused job never says that work continues.
- A new job or a picked maybe clip refused at the plan's monthly money limit (402 `PROVIDER_COST_BUDGET_EXCEEDED`)
  reads the chat usage-limit sentence, never a token or an amount (`highlightRequestErrorMessage`). When the server
  cannot ask about the limit it answers `HIGHLIGHT_BILLING_UNAVAILABLE` ("try again later"). The `highlight-cost.*`
  admin settings have their names in all 13 locales.

### Daily tokens (ADR-257)

- The price step shows `HighlightDailyTokensNote`: "Uses up to about {tokens} of your daily AI tokens", from the optional
  `dailyTokensEstimate` (grouped for the language by `formatHighlightTokens`; nothing is drawn when an older server
  sends none), for a Free job too. It is a figure, never a price.
- `HIGHLIGHT_DAILY_TOKENS_EXHAUSTED` (409, on the estimate, on Start and on Resume) has its own sentence
  (`highlights.errors.dailyTokensExhausted`), mapped in `HIGHLIGHT_ERROR_MESSAGES`.
- New strings (`estimate.dailyTokens`, `job.pausedTokens`, `job.seePlans`, `errors.dailyTokensExhausted`) exist in all 13
  locales; `job.pausedCredits` no longer names the plan allowance. `components/highlights/__tests__/highlight-daily-tokens.test.tsx`
  proves the figure, the panel for each reason, the mapping and the locales.

## Narrated-video label

`HighlightNarratedNote` (owner decision 2026-11-30) is on the new-job screen and on the price card: clips work best on
narrated video; unscripted talk can cut mid-sentence. Keep it until the cutter handles unscripted talk.

## Model picker

Cloud chat models from the shared catalog, then only what `POST /highlights/models/eligibility` accepts
(`useHighlightModelEligibility`, asked in 200s, cached): accepted rows selectable, "not allowed" rows locked with the
app's "Not on your plan" look, everything else hidden, and who can see comes from the server. Nothing is offered until
it answers; a failure shows Retry. Free picks are capped by the config's `maxModels`.

### Who sees images (2026-12-01)

Any picks may start a job. The screens say who reads images and what it changes:

- Every row that reads images shows an eye and the words "Sees images" under the name (`ModelSeesImagesLabel` in the
  shared `ParallelModelRowView`, so chat Compare and Consensus show it too). Picked chips show it, and their spoken
  name includes it. A "Sees images" toggle (44px, `aria-pressed`) narrows the list only; picks and counts stay.
- On the models step, "No results" means the search or filter hid every model. Loading, a failed load and an
  account with no suitable model show only their own line.
- With fewer than 2 seeing picks (`HIGHLIGHT_FRAME_CHECK_MIN_SEEING`) the models step and the price step show a plain
  note (`HighlightFramesNotice`, not an alert): clips are chosen from the speech and ClawAI's frame notes, and the
  pictures are not double-checked. With automatic upload on it adds that nothing uploads by itself. The job view shows
  the same, and a clip whose frame check is `UNAVAILABLE` carries "Pictures not checked by your models".
- When the policy asks for a minimum above 0, the hint states it; below it the price step shows the error and keeps
  Start off.
- The price shows one figure when both ends read the same, and the minutes line uses `pluralText` with all plural
  forms in 13 locales.

## Admin policy bounds

The editor marks what the server would refuse (`highlightPolicyProblems`): ranges come with the policy (`bounds`);
the two-field rules, "only Free may be unpriced" and "the default plan stays off" mirror
`highlight-policy-rules.utility.ts`. Save stays off while anything is marked. The server still validates.

## Admin platform model chains

`/admin/highlights` "Platform models that look at frames" and "Platform text models" are chosen with the chat
`ModelPicker`, never typed ([rules/71](../../rules/71-admins-choose-models-from-the-shared-picker.md)). There is no
request style control.

- **One list for both admin screens.** `usePlatformModelCatalog` is `useAvailableModels` (the chat source) passed
  through `platformModelCatalog`: connectors the platform can dial (`platformModelApiStyleFor`), no image, video or
  audio generators, the admin's own plan never locks a row, and the frame list keeps only rows with the catalog's
  Vision capability. `/admin/live` uses the same catalog, utility and `PlatformModelPickerField`.
- **Editing.** One pick writes connector, model and style. The "Add model" picker appends the chosen model, so a chain
  never holds an empty entry; at most five, at least one.
- **A saved model that is no longer offered** stays under its stored name in the group "Saved, not offered now",
  tagged "Unavailable" with a note under the row. Nothing rewrites it. Ids are matched with `modelMatchKey`, so
  `models/gemini-x` and `gemini-x` are one model. While the list is loading nothing is marked; if it cannot be read, a
  message says so.
- **Refusals** from the save guard are translated by `PLATFORM_MODEL_ERROR_MESSAGE_KEYS` (`platformModels.errors.*`,
  13 locales).
- A save also sends the connector's style for every stored entry, which repairs an old wrong value.
- **Two optional speech chains (ADR-303, 2026-12-13).** The same editor shows "Platform speech models for the whole video, in
  order (optional)" and "Platform speech models for clip captions, in order (optional)" (`HighlightPolicyChain.SPEECH` and
  `SPEECH_CLIP`, hints `platformModels.speechHint` and `speechClipHint`). They use the same `PlatformModelPickerField` and the
  catalog's audio-capable rows (`catalog.speech`), may be empty (unlike the text and frame chains) and are never seeded: an empty
  chain is not written and means file-service picks its own models. Runbook:
  [runbook-highlight-speech-chains](../11-runbooks/runbook-highlight-speech-chains.md).

## Uploads whose link was deleted

A row with `videoIdRemoved` (YouTube's 30-day rule) says ClawAI deleted the saved link, and offers no retry and no
visibility.

## Retry an unsuccessful job (ADR-270)

Decision: [ADR-270](../13-adr/adr-270-highlight-retry-style-request-visibility-and-kept-upload.md).

- A list row and the job page offer **Retry** when the server says `retryable` and the user may start new work
  (`HighlightRetryButton`). For a **FAILED** job it is a button (`HighlightContinueButton`, `useHighlightContinue`)
  that calls `POST /highlights/jobs/:id/continue`: the same job goes back to the queue and carries on, keeping its
  finished work and what it already paid. On success the job query is set from the answer (the page shows it running,
  the stream takes over), the lists are refreshed and a toast says so (`highlights.retry.continued`). When the server
  answers 409 or 422 (a refund already started, results gone, nothing left to run) the user is sent to the wizard as
  below. Any other error is a toast (`highlights.retry.continueError`). Other retryable states (for example cancelled)
  keep the link to `/highlights/new?retry=<jobId>`.
- `useHighlightRetry` reads `GET /highlights/jobs/:id/retry-draft` once per visit and fills the wizard: source, models,
  settings, instructions and publishing choices. A link is checked again; an uploaded file still kept is adopted
  (`useHighlightUpload.adopt`: the page never cancels it, also on leaving or choosing another file); a file that is
  gone is said so and asked for again.
- Then it jumps to the first step that still needs the user, normally **Price and start**
  (`highlightRetryStep`). It never creates a job: the user ticks the rights again (needed for upload), sees a fresh
  price and presses Start, with a new `Idempotency-Key`.
- A model that can no longer judge for this user stays listed as "No longer available", is named in an alert and
  blocks Next until the user removes it; nothing is replaced silently. The same holds for a saved draft.
- A saved YouTube channel that is no longer connected counts as no channel (`withConnectedHighlightAccount`).
- Specs: `components/highlights/__tests__/highlight-retry.test.tsx`, `highlight-retry-button.test.tsx`,
  `hooks/highlights/__tests__/use-highlight-continue.test.tsx` (success, 409 and 422 fallback, other error),
  `utilities/__tests__/highlight-retry.utility.test.ts`.

## Instructions for the AI (ADR-270)

Step 3 has an optional textarea beside the output language: `settings.styleInstructions`, at most 500 characters with a
counter, sent trimmed and omitted when empty. Its hint says it affects titles, descriptions and tags. It is user text:
its direction follows what is typed (`textFieldDirection`).

## Errors and live updates

Errors are shown by code (`constants/highlight-error.constants.ts`), never the server's message; a new
`HighlightErrorCode` fails the typecheck until mapped (`HIGHLIGHT_BILLING_UNAVAILABLE` says nothing was charged). The
job stream writes into the query cache; if it is lost, a 10 s poll runs at most 360 times. The YouTube callback exchange
is a `useQuery` on purpose, so Strict Mode sends it once.

## Checking it

`npm run typecheck` is incremental and once passed while 12 locales missed a key. After a dictionary change run
`npm run typecheck -w @claw/frontend -- --incremental false`.

## Not built

Caption styling settings, source previews, and removing a saved Google secret from the admin form.

## Admin card: paid YouTube fetch (`/admin/highlights`, ADR-302, 2026-12-13)

Built and unit-tested; not deployed, live proof pending. The Overview and settings tab has a card, next to the YouTube
app card, for the paid fetch of YouTube links our server is refused on
([ADR-302](../13-adr/adr-302-highlight-paid-fetch-for-refused-youtube-links.md),
[runbook](../11-runbooks/runbook-highlight-source-fetch.md)).

- **What it shows and sets:** the switch (off by default), the API token field (write-only: it never shows the stored key,
  only that one is stored; an empty save keeps it, a remove option clears it), the quality select (360p, 480p, 720p,
  1080p; 144p and 240p are never offered), three numbers (download links a job may ask for, paid calls a day, wait in
  seconds; the server's bounds are the authority), a **Test** button (plan name and credit left, or why not) and "used
  today" (paid calls in the UTC day).
- **Code:** `components/admin/highlights/admin-highlight-source-fetch.tsx` (with `-token` and `-test` parts),
  `hooks/admin/highlights/use-admin-highlight-source-fetch.ts`, `getSourceFetch`, `saveSourceFetch` and `testSourceFetch`
  in `repositories/highlights/highlight-admin.repository.ts`, constants in `constants/highlight-source-fetch.constants.ts`,
  text under `highlights.admin.sourceFetch*` in all 13 locales. Types are `HighlightAdminSourceFetch*` from
  `@claw/shared-types`.
- **No model is chosen here**, so [rule 71](../../rules/71-admins-choose-models-from-the-shared-picker.md) does not apply.

## Previous-jobs search (`/highlights`, 2026-12-11)

The box matches the title, the platform (links only), the status in any of the 13 languages and the words for an
uploaded file ([live service guide](../04-backend/service-guide-live.md)). A search with no match says so
(`highlights.previousJobs.searchEmpty`), not that there are no previous jobs.

## Admin job list (`/admin/highlights`, Jobs tab, 2026-12-03)

The all-jobs table used to sit at the bottom of the admin page and grew with every "Load more". It is now its own
tab. Only one page is rendered, 10, 20 or 50 rows (the server caps a page at 50), with Previous / Next and the page
number. The server pages by cursor (`createdAt` + `id`, newest first), so there is no offset scan and no total count;
Previous steps back through the cursors already seen. The list is read only while the Jobs tab is open, and the page on
screen stays until the next one arrives. Migration `20261203130000_highlight_jobs_admin_list_index` adds the
`(created_at DESC, id DESC)` index the list sorts by. Code: `useAdminHighlightJobs`, `AdminHighlightJobsPager`.
