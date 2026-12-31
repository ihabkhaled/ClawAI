# 2026-12-30 - One answer body on every chat surface

- **Before:** eight lab cards drew answers as plain text (tables showed as pipes). Compare lanes had no citation links
  and no delivered files. The live answer was plain text until it finished. The Compare dialog and the critic lists had
  direction faults. A markdown image without alt text was labelled in English on every language.
- **After:** bubble, Compare, labs, judge, critic, dialog and interim text share `AnswerBody` / `AnswerText`. The live
  answer is markdown in parts. The image label is translated.
- **Why:** rules/59, the owner's rich-answers request (web stage 1). Decision: ADR-349.
- **Not covered:** public share pages, the coding agent, ordered answer blocks, charts, image grids, questions.
