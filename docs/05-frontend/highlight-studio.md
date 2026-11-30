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

## Gates

The navigation entry needs `HIGHLIGHTS_USE` and `config.featureAvailable`; the create form needs `planAllowed`. A
user's own jobs, downloads and deletes stay visible when new work is blocked. The admin entry never depends on the
switch.

## Clips

A clip always offers download, title, description and one comma-separated tags string, each with a copy button. Only a
URL under `/api/v1/highlights/media/` is played or downloaded (`resolveHighlightMediaUrl`), one player at a time.
Model, research and server text is rendered as text with a resolved direction, never HTML.

"Best first" sorts by the server's rank, which follows the score (2026-11-30). Model names (the pick chips, "Judged
by", each judge's vote and a refused pick) are shown without the catalog's `models/` prefix (`highlightModelName`).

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

- The job figure is an **upper bound**: "Up to {amount} spent". A picked model's real cost is disclosed to
  live-service only for a pay-as-you-go account; for every other account the call counts at its reserved maximum,
  so the wallet is debited that much or less (first real jobs: $0.31 shown, $0.26 debited; $0.064 shown, $0.015
  debited). Do not write "spent {amount}" without "up to" until live-service knows the settled cost.
- A `CREDITS` pause also covers a used-up plan AI allowance (chat answers `QUOTA_*`), so the panel names both.
  Adding credit does not lift a daily token limit.
- A paused job never says that work continues.

## Errors and live updates

Errors are shown by code (`constants/highlight-error.constants.ts`), never the server's message; a new
`HighlightErrorCode` fails the typecheck until mapped (`HIGHLIGHT_BILLING_UNAVAILABLE` says nothing was charged). The
job stream writes into the query cache; if it is lost, a 10 s poll runs at most 360 times. The YouTube callback exchange
is a `useQuery` on purpose, so Strict Mode sends it once.

## Checking it

`npm run typecheck` is incremental and once passed while 12 locales missed a key. After a dictionary change run
`npm run typecheck -w @claw/frontend -- --incremental false`.

## Not built

Re-render, trim and caption settings, source previews, removing a saved Google secret from the admin form, range
validation in the policy editor, and a list of models eligible as picks (the picker shows every cloud chat model; the
server refuses an ineligible one).
