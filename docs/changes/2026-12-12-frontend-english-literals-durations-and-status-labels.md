# Change - No hard-coded English for statuses, durations and provenance; research transcript direction

## Files

- `apps/claw-frontend/src/constants/ui-text-label.constants.ts`, `code-label.constants.ts`, `research.constants.ts` (literal key maps)
- `apps/claw-frontend/src/lib/i18n/locales/ui-text-translations.ts` and the 13 locale files (`uiText`, `research.runError`), `media-ui-translations.ts` (`failureDetail.pdfPassword`)
- `apps/claw-frontend/src/utilities/format-duration.utility.ts` (`formatElapsed`, `formatStageDuration`), `format.utility.ts`, `observability-*.utility.ts`
- `apps/claw-frontend/src/components/chat/research-transcript-panel.tsx` and the model, risk, log and error-boundary components that printed English

## What changed

- File status, connector release stage, local-model role, sign-in method, runtime health, risk grade and router quality
  tier now read through literal maps; `/routing/models` and the admin model pages no longer show raw codes.
- Latencies and stage times use `Intl` units; message provenance lines ("Research: ...", "unknown") are translated.
- The research transcript panel gives each line of a snippet or extracted page its own direction (`BidiPlainText`).
- A failed research run shows `research.runError.<CODE>`; a password-protected PDF (`PDF_PASSWORD_PROTECTED:`) has its own
  attachment failure sentence.

## Verification

`status-label-keys.test.ts` resolves every key in 13 locales; `research-transcript-panel.test.tsx` checks per-line direction and that
no block stays on a bare `dir="auto"`.
