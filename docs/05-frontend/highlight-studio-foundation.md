# Highlight Studio foundation in the frontend (2026-11-29)

Highlight Studio is not live. This note records the first change, made before any screen existed; the screens
that followed are described in [highlight-studio](highlight-studio.md). This change added only what the shared
contracts require, so the app stays complete when the feature ships.

- Billing usage labels for the two new surfaces, `HIGHLIGHT_STUDIO` and `HIGHLIGHT_MODELS`
  (`constants/credit.constants.ts`, `billing.credit.surface.*` in all 13 locales).
- Three notification kinds (highlights ready, highlights failed, YouTube needs reconnecting) with their texts,
  icons (`constants/notifications.constants.ts`, `constants/thread-community.constants.ts`) and counts-only
  parameters: no video title ever appears in a notification.
- The bell's empty state and the notification settings line no longer mention Threads only.
- The three audio input price strings for the admin Model Prices page (`adminModelCosts.*audioInput*`).

Rules for the screen that follows: show the navigation entry and routes only when the user holds
`HIGHLIGHTS_USE` and `GET /highlights/config` says the feature is available.
