-- Google shuts gemini-2.5-flash-preview-tts down on 2026-12-18. Move a "Read aloud" voice row that still
-- holds that old seeded default to gemini-3.8-flash-lite-tts (priced by cost seed v18). A row an
-- administrator changed to any other model is left alone; running this twice changes nothing.
UPDATE "assistant_models"
SET "model_alias" = 'gemini-3.8-flash-lite-tts',
    "deployment_id" = NULL,
    "updated_at" = CURRENT_TIMESTAMP
WHERE "role" = 'TTS_VOICE'
  AND "provider" = 'GEMINI'
  AND regexp_replace("model_alias", '^models/', '') = 'gemini-2.5-flash-preview-tts';
