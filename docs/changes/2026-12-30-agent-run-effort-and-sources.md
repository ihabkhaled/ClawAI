# 2026-12-30: an agent run keeps the picked effort and stores its web sources

Before: the coding agent sent the picked Model effort, and the server lost it when it marked the run as published, so
every level cost and answered the same. An answer cited `[3][4][7]`, but its source list was never stored.

After: the stored message is the base of that mark, so effort and app language survive. The answer of an agent run is
stored with the numbered sources its model was shown, the way normal chat stores them.

Why: owner order to prove effort and sources with real models. Both faults were found by the first live runs, not by a
unit test: the specs checked the parts separately.

Details: [chat service guide](../04-backend/service-guide-chat.md). Proof:
[QA record](../qa-evidence/2026-12-30-agent-run-effort-and-sources.md).

Stale when: `markPublished` merges in the database instead of replacing.
