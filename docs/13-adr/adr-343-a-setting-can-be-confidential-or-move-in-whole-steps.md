# ADR-343: A setting can be confidential, or move in whole steps

- Status: Accepted
- Date: 2026-12-30
- Asked by: the owner

## Context

Every tunable number is a registry setting ([ADR-295](adr-295-business-and-operational-numbers-are-registry-settings.md)),
and every admin who may view settings saw every value: in the list, in the history and in the `settings.changed` audit
line. Some numbers are for the people who may change them only. Separately, some shares are shown to users as whole
percents, but `step` was only a hint for the editor: the server stored any value inside the bounds.

## Decision

1. A definition may say `confidential: true`. For a viewer who may not change the key, `toSettingView` returns no value and
   `redacted: true`, and `redactHistory` removes the old value, the new value and the written reason, which may name the
   number. Who changed it, when and at which version stay visible. The audit line carries neither value nor reason.
2. The history table keeps the full record. Nothing is encrypted: a confidential number is not a secret, and a secret is
   still never a setting.
3. Only auth-service applies the history and audit halves today. A repository test refuses the flag in any other
   service's registry until that service does the same.
4. A whole-number definition may say `multipleOf: n`. The one bounds check refuses any other value, so the editor, the
   server and the reader agree. Nothing is rounded.
5. The first confidential key is `auth.deepResearchGrossMarginBps`. Its default, 0, means "not set", and the price rule
   that will read it refuses a new paid job until it is set. No migration, seed, env var or script writes another value.

## Consequences

- A service that adds a confidential setting must redact its history endpoint and its audit line first.
- An older image of auth-service does not know the flag or the new keys. It would list a stored row of an unknown key as an
  orphan, with its value. Do not set the margin until a rollback can no longer reach such an image.
- A stored value that is not a multiple of `multipleOf` is invalid like an out-of-range one: the reader reports it and
  keeps the last valid value or the default.

## Alternatives

- A separate permission to view: needs a new permission and role changes, and the audit line would still carry the value.
- Keep the number in an env var: not audited, and against rule 76.
- Round a part of a percent on save: stores a value nobody chose.
