-- "Read aloud" now defaults to the AUDIO_AUTO speech list (Grok, ElevenLabs v4 Turbo through OpenRouter,
-- then Google; image-service media settings) and OpenAI's speech models close on 2027-01-06. A TTS_VOICE
-- role that still holds EXACTLY the two rows the old seed wrote (1: GEMINI gemini-3.8-flash-lite-tts,
-- 2: OPENAI tts-1, both enabled) was never edited by an administrator: it is emptied, and an empty
-- role means "use the speech list". Any other list is an administrator's own order and is left alone
-- (chat-service adds the speech list behind a list of OpenAI models only). Running it twice changes nothing.
DELETE FROM "assistant_models"
WHERE "role" = 'TTS_VOICE'
  AND (SELECT count(*) FROM "assistant_models" WHERE "role" = 'TTS_VOICE') = 2
  AND EXISTS (
    SELECT 1 FROM "assistant_models"
    WHERE "role" = 'TTS_VOICE' AND "order" = 1 AND "enabled" = true AND "provider" = 'GEMINI'
      AND regexp_replace("model_alias", '^models/', '') = 'gemini-3.8-flash-lite-tts'
  )
  AND EXISTS (
    SELECT 1 FROM "assistant_models"
    WHERE "role" = 'TTS_VOICE' AND "order" = 2 AND "enabled" = true AND "provider" = 'OPENAI'
      AND "model_alias" = 'tts-1'
  );
