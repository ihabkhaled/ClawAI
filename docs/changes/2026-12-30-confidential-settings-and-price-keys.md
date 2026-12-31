# Confidential settings, price rule keys and contracts (30 December 2026)

- **What:** shared types for the next Deep research price rule; eight auth settings for it (with a daily charge limit and a top-up count per job); the wire word of each start refusal; a `confidential` flag and a
  `multipleOf` rule in the settings registry; the admin page says when a value is hidden.
- **Why:** the next price rule needs its numbers and words in place before any flow uses them, and one of those numbers is for
  its editors only.
- **Before:** every admin who could view settings saw every value and its history.
- **Now:** a confidential value and its history are hidden from who cannot change it and never in the audit line. The new keys
  are off or not set, and nothing reads them, so no price, charge or refund changes.
- **Next:** the flows that freeze the rule on a job read these keys; the wallet flag's description then drops its last sentence.
- **Decision:** [ADR-343](../13-adr/adr-343-a-setting-can-be-confidential-or-move-in-whole-steps.md).
- **Rollback:** revert the commit. The boot seeder's extra rows are inert; do not set the margin while a rollback could reach an
  older image.
