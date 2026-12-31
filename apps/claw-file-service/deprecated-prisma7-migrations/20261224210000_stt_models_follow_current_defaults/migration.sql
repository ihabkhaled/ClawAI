-- Google reroutes gemini-2.5-flash since 2026-12-01 (tools/lib/vendor-shutdowns.constants.mjs), so a seeded row naming it would
-- call one model and price another. The registry defaults of file.stt.hardLanguageModel and file.stt.recheckModel moved to
-- models that have an audio price row; a seeded row keeps its old text, so move the ones that were never touched.
--
-- Only a row that is still the seeded default is moved: its value is the old default, its default_hash is the hash of that
-- old default (FNV-1a 64, the same as @claw/shared-settings hashSettingText) and no history row exists for the key, so no
-- admin ever changed or reset it. A row an admin set, even to the same text, has a history row and is left alone.
-- Idempotent: after the update no row matches the old value any more. file.stt.easyLanguageModel (gemini-2.5-flash-lite,
-- not rerouted, priced for audio) keeps its default.

UPDATE "tunable_settings" AS s
SET "value" = 'gemini-3.1-flash-lite',
    "default_hash" = 'ee282d805b816e93',
    "version" = s."version" + 1,
    "updated_at" = CURRENT_TIMESTAMP
WHERE s."key" = 'file.stt.hardLanguageModel'
  AND s."value" = 'gemini-2.5-flash'
  AND s."default_hash" = '796c9cbdca12462f'
  AND NOT EXISTS (SELECT 1 FROM "tunable_setting_history" AS h WHERE h."key" = s."key");

UPDATE "tunable_settings" AS s
SET "value" = 'gemini-3-flash-preview',
    "default_hash" = '4a8a996893c16c5c',
    "version" = s."version" + 1,
    "updated_at" = CURRENT_TIMESTAMP
WHERE s."key" = 'file.stt.recheckModel'
  AND s."value" = 'gemini-2.5-flash'
  AND s."default_hash" = '796c9cbdca12462f'
  AND NOT EXISTS (SELECT 1 FROM "tunable_setting_history" AS h WHERE h."key" = s."key");
