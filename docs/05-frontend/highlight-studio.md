# Highlight Studio in the frontend

Built 2026-11-29 and 2026-11-30, tested with component, hook and utility tests, and on 2026-11-30 driven headless
against the local stack with real jobs at 1440, 768 and 390 px and in Arabic
([QA record](../qa-evidence/2026-11-30-highlight-real-video.md)). The feature is seeded off. Decision: [ADR-237](../13-adr/adr-237-highlight-studio.md). Backend:
[service-guide-live](../04-backend/service-guide-live.md).

## Routes

| Route                          | What it is                                                           |
| ------------------------------ | -------------------------------------------------------------------- |
| `/highlights`                  | The user's jobs, and the YouTube connection panel (`?panel=youtube`) |
| `/highlights/new`              | The four-step wizard: link, output, models, publish and price        |
| `/highlights/[jobId]`          | Progress, research notes, clips, uploads, resume and delete          |
| `/highlights/youtube/callback` | Google's redirect target; posts `code` and `state` once              |
| `/admin/highlights`            | Overview, jobs, policy and the Google OAuth app                      |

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

## Clips

A clip always offers download, title, description and one comma-separated tags string, each with a copy button. Only a
URL under `/api/v1/highlights/media/` is played or downloaded (`resolveHighlightMediaUrl`), one player at a time.
Model, research and server text is rendered as text with a resolved direction, never HTML.

The judges list is searched like the chat picker (2026-12-02): every typed word must appear in the model's name, id, provider key or provider heading, so "ollama" lists that provider's models (`buildParallelModelRows`, shared with Compare). Rows the plan excludes are dimmed with "Not on your plan" and cannot be ticked; the cost band shows beside the name. Chat's "credit would pay" dimming is not drawn here on purpose: a Free job's judges are paid by ClawAI and a paid job is charged per call.

"Best first" sorts by the server's rank, which follows the score (2026-11-30). Model names (the pick chips, "Judged
by", each judge's vote and a refused pick) are shown without the catalog's `models/` prefix (`highlightModelName`).

## How long results last (ADR-249)

Owner rule: results can be downloaded for 2 hours after the job finishes, then they are deleted and must be generated
and paid for again. The hours come from the server (`resultRetentionHours` on the estimate and the job); never write
a number into the app's strings.

- **Price step:** `HighlightRetentionNotice` sits above the Start button (`highlights.retention.notice`, plural).
  A running job shows the same notice.
- **Ended job:** `HighlightResultsPanel` shows the exact local deadline (with its time zone) and the time left,
  rounded down (`utilities/highlight-deadline.utility.ts`). The job list rows show the same, or "Results deleted".
- **Expired:** the panel explains what was deleted and links to a new job; the clip grid is not drawn.
- **The browser never declares a deletion.** At its deadline `useHighlightResultsDeadline` reads the job again
  (bounded, every 10 s) until the server says `resultsExpired`, so a wrong clock claims nothing. A download refused
  with `HIGHLIGHT_RESULTS_EXPIRED` reloads the job too.
- The status frame of the stream carries no deadline: an ending frame reloads the job.
- **Bell:** `HIGHLIGHTS_READY` with `params.availableUntil` uses `deadlineBody` (local time); an older notice without
  it keeps `body`.
- Specs: `components/highlights/__tests__/highlight-results-deadline.test.tsx`.

## YouTube upload

- Offered only when `youtubeUpload === AVAILABLE`, never for a YouTube link.
- Made for kids, paid promotion and altered content have no default. The rights tick belongs to one checked link and is
  never saved. The connect button sends `HIGHLIGHT_YOUTUBE_CONSENT_VERSION` from `@claw/shared-types`.
- **Automatic uploads are always private.** The wizard offers no visibility for them
  (`HighlightUploadFields isAutomatic`), says they are private and that only the best clips that pass every check are
  uploaded, at most 5; it sends `visibility: PRIVATE`. A row with `isAutomatic` says it is private and offers no
  change. The upload dialog (manual) keeps the visibility picker. There is no "publish publicly?" confirmation in the
  wizard any more: nothing it starts can be public.
- An upload row offers **Retry** only without a `videoId` (the server never sends a video twice), and **Cancel** only
  below 100% (`HIGHLIGHT_UPLOAD_ALL_SENT_PERCENT`: from there the server answers 409). Every action, also a refused one,
  reloads the clips, so a stale row corrects itself (`canRetryHighlightPublication`, `canCancelHighlightPublication`,
  `canChangeHighlightVisibility`).

## Money and pauses

- Spend is `walletChargeMicroUsd` only (`highlightWalletMessage`), four digits like the credit history: charged,
  "covered by ClawAI" (nothing approved and ClawAI pays the models), "nothing from your wallet", or "unavailable"
  when it cannot be read. `chargedMicroUsd` is the amount counted against the approval and is never shown to a user;
  the admin list labels it "Counted toward approval". The finished notification carries no amount.
- A Free estimate shows no price and no approval field; Start sends an approval of 0
  (`isHighlightFullyCovered`).
- A `CREDITS` pause also covers a used-up plan AI allowance (chat answers `QUOTA_*`), so the panel names both.
  Adding credit does not lift a daily token limit. A Free job never pauses for either.
- A paused job never says that work continues.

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

## Uploads whose link was deleted

A row with `videoIdRemoved` (YouTube's 30-day rule) says ClawAI deleted the saved link, and offers no retry and no
visibility.

## Errors and live updates

Errors are shown by code (`constants/highlight-error.constants.ts`), never the server's message; a new
`HighlightErrorCode` fails the typecheck until mapped (`HIGHLIGHT_BILLING_UNAVAILABLE` says nothing was charged). The
job stream writes into the query cache; if it is lost, a 10 s poll runs at most 360 times. The YouTube callback exchange
is a `useQuery` on purpose, so Strict Mode sends it once.

## Checking it

`npm run typecheck` is incremental and once passed while 12 locales missed a key. After a dictionary change run
`npm run typecheck -w @claw/frontend -- --incremental false`.

## Not built

Re-render, trim and caption settings, source previews, and removing a saved Google secret from the admin form.
