# 2026-12-30 - Rich answers are tested in every language

- **Before:** the copy button told screen readers "Copy" and "Copied!" in English in every language. In Persian, the
  Compare latency and the credit reset dates were written with Persian digits.
- **After:** the copy button uses the reader's language. Response times, durations, speeds and credit reset dates use
  Latin digits (the Persian calendar stays).
- **How it is held:** `apps/claw-frontend/src/components/chat/__tests__/rich-answers-languages.test.tsx` draws six cases
  (long answer, charts, questions, files and media, reply choice, limit notice and thinking time) with the real
  dictionary of every locale that has a file in `fixtures/rich-answers/`. The file's header describes the JSON shape.
- **Not covered:** jsdom has no layout, so it proves text, `dir` attributes and sent payloads, not painted direction.
