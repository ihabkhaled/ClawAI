# Add a platform-paid helper call

Use when a step needs a small model to judge or restate something before the main call. Example to copy:
`apps/claw-chat-service/src/modules/chat-messages/managers/runtime-v2-request-helper.manager.ts`
([ADR-334](../docs/13-adr/adr-334-a-coding-runs-first-turn-gets-request-notes.md)).

1. Call `ResearchGateService.askPlanner` with a parse function and a time budget. It walks the admin's planner models;
   the platform pays. Do not add a second classifier where one already runs.
2. Run it under the turn's privacy scope (`runInLocalOnlyScope`), so a local-only turn never reaches a cloud model.
3. Give it the words the user typed. Redact passwords before cutting. Wrap them in tags and strip those tags from the input.
4. Validate the reply with Zod. Put each field on one line. Label the block as data, never instructions, and add it
   after the cached prefix.
5. It may never add a tool or a permission. Off, slow, failing or unreadable returns null and the turn goes on.
6. The on/off, input cap and timeout are registry settings with admin text in every locale
   ([rule 76](../rules/76-business-and-operational-numbers-are-registry-settings.md)).
7. Skip trivial text. Test: each failure path leaves the turn unchanged.
