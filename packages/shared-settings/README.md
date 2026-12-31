# @claw/shared-settings

Admin-tunable settings with one definition, one bounds check and one cached reader.
Pure TypeScript: no Nest, no Prisma, no Mongo; the only dependency is `zod`. A service
supplies the I/O (`load`, a `SettingsStore`, a clock and two sinks); this package holds
the rules, so every service validates, caches, seeds and edits settings the same way.

## Define

```ts
const highlights = defineRegistry(
  'highlights',
  {
    maxClips: defineSetting({
      key: 'highlights.maxClips',
      type: SettingType.Int,
      default: 10,
      min: 1,
      max: 50,
      unit: 'clips',
      description: 'Most clips one job may produce.',
      group: 'Limits',
      appliesAt: SettingAppliesAt.NextRun,
    }),
    // ...
  },
  {
    relations: [
      {
        left: 'highlights.minClipMs',
        operator: SettingRelationOperator.LessOrEqual,
        right: 'highlights.maxClipMs',
      },
    ],
  },
);
highlights.settings.maxClips; // the typed definition
```

`defineSetting` and `defineRegistry` throw at module load for: a bad key, a default outside
its own bounds, `min > max`, a `model_id` with no `modelRole`, an enum default not in its
options, a duplicate key, a key outside the scope, a relation over a missing or non-numeric
key, and a relation the defaults themselves break.

A service that hosts another scope's settings beside its own passes
`combineRegistries(own, other, ...)` to `TunableSettingsModule.register`: one table, one seed, one admin
screen, and rows of every hosted scope are known (never reported as orphans).

Types: `int`, `bigint`, `float`, `bool`, `enum`, `duration_s`, `micro_usd`, `model_id`.
`bigint` and `micro_usd` are held as `bigint` and travel as decimal strings. Nothing in the
source rounds or loosely parses a number (a spec scans the source for it).

Two optional rules:

- `multipleOf: n` (int and duration_s): a value that is not a multiple of `n` is refused, never rounded. `step` only guides the
  editor.
- `confidential: true`: `toSettingView` gives a viewer who may not change the key no value (`redacted: true`), and
  `redactHistory` strips the old value, new value and reason. The owning service must use it on its history endpoint and leave
  the value out of its own audit line ([ADR-343](../../docs/13-adr/adr-343-a-setting-can-be-confidential-or-move-in-whole-steps.md)).

## Validate (backend and editor)

`validateValue(spec, raw)` is the single bounds check. It accepts the value or its wire form
and returns `{ ok: true, value }` or `{ ok: false, code, message, min, max }` with code
`SETTING_OUT_OF_BOUNDS` or `SETTING_WRONG_TYPE`. It never clamps. A definition satisfies
`SettingValueSpec`, and so does a `SettingView` from the API, so the editor calls the same
function. Cross-key rules: `findRelationViolations`, code `SETTING_RELATION_VIOLATED`.

## Read

```ts
const reader = new CachedSettingsReader({ load, registries: [highlights], clock, logger, metrics });
await reader.ensureLoaded(); // on boot; never rejects
reader.get(highlights.settings.maxClips); // synchronous, typed: number
await reader.invalidate(['highlights.maxClips']); // after a local write
reader.loadedVersion(); // for the health endpoint
```

- One bulk query for the whole table, single-flight. TTL 60 s with plus or minus 20 % jitter;
  a key's own `ttlSeconds` (kill switches: 15) makes it reload earlier. A reload runs in the
  background while the old value is served.
- A failed load keeps the last good values indefinitely, sets the gauge `settings_stale_seconds`,
  logs at most once a minute and retries every 5 s. On a cold start a key serves its default,
  or throws `SETTING_UNAVAILABLE` when its `failMode` is `refuse`.
- A stored value that fails `validateValue` is never clamped: the reader keeps the last valid
  value, else the default, counts `settings_invalid{key}` and logs once. A broken relation sends
  both keys to their defaults.

## Seed and drift

`planSeed(registry, existingKeys)` returns the rows to insert (`key`, `value`, `defaultHash`).
`describeDrift(registry, rows)` lists orphan rows (no definition) and rows that still hold the
old default after the registry default moved. Both are pure.

## Edit

Implement `SettingsStore` (and its `transaction` callback) over Prisma or Mongo, then
`applySettingUpdate(store, registry, input, actor)` and `resetSetting(...)`. They check the key,
the permission, the reason (at least ten characters when `danger` is `dangerous`), the bounds,
the relations and `expectedVersion` (409 `SETTING_VERSION_CONFLICT`), then write the row and its
history row in one transaction. They return `{ ok, view }` or `{ ok: false, status, error }` and
throw nothing for a bad request; the controller maps that onto its own exception type.
`toSettingView`, the zod schemas (`settingViewSchema`, `buildSettingUpdateRequestSchema`, ...)
and `SETTING_ERROR_STATUS` are the wire contract.

A model setting must be chosen with the shared `ModelPicker` ([rule 71](../../rules/71-admins-choose-models-from-the-shared-picker.md)):
`modelRole` tells the picker which list to show, and the server still checks the id.
