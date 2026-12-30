# 2026-12-30 - "Thought for N seconds" and the limit card in Compare and the labs

- **Before:** the stored reasoning panel had no time. A send refused for a plan limit in Compare or a lab showed a
  toast or a generic error. The limit card existed only in threads.
- **After:** the panel says how long the model thought when that was measured. Compare and the nine labs show the same
  `ChatLimitNoticeCard` as a thread, until the next send or leaving the page.
- **Why:** rules/59, the owner's rich-answers request (web stage 8, first part).
- **Not covered:** a refusal that arrives over the live stream after a lab run was accepted; old answers; a
  "Worked for" activity row (no stored whole-turn time or tool count for every surface).
- **Switch:** none. Both are additive: one metadata number and one client card.
