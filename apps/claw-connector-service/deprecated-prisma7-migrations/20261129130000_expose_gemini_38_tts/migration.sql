-- The Gemini 3.8 TTS models are now priced (routing cost seed v18), so offer them like every other priced
-- media model (see 20261101120000_expose_priced_media_models_v2). Only UNEXPOSED-ACTIVE or REMOVED rows on
-- enabled Gemini connectors change; a second run finds none.
WITH rows AS (
  SELECT cm."id"
  FROM "connector_models" cm
  JOIN "connectors" c ON c."id" = cm."connector_id"
  LEFT JOIN "connector_provider_definitions" pd ON pd."id" = c."provider_definition_id"
  WHERE c."is_enabled" = true
    AND (cm."lifecycle" = 'REMOVED' OR (cm."lifecycle" = 'ACTIVE' AND cm."exposure" = 'UNEXPOSED'))
    AND (upper(COALESCE(pd."key", '')) = 'GEMINI' OR cm."provider"::text = 'GEMINI')
    AND regexp_replace(cm."model_key", '^models/', '')
      IN ('gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts')
)
UPDATE "connector_models" cm
SET "exposure" = 'EXPOSED',
    "lifecycle" = 'ACTIVE',
    "kind" = 'AUDIO'::"ModelKind"
FROM rows r
WHERE cm."id" = r."id";
