import { z } from 'zod';

// Inbound contracts for OpenAI-compatible preset model lists (ADR-117).
//
// These validate a THIRD PARTY's response, so every field but the id is
// optional and nullable, and unknown fields are dropped. Entries are parsed one
// at a time by the caller: one malformed model must not hide the other 400.

const stringList = z.array(z.string()).nullish();
const priceText = z.union([z.string().max(40), z.number()]).nullish();
// OpenRouter writes `context_length: 0` for video and transcription models. A size
// that is not a positive whole number means "not published"; it must not drop the model.
const tokenCount = z.number().int().positive().nullish().catch(undefined);

export const openAICompatibleModelEntrySchema = z.object({
  id: z.string().min(1).max(300),
  name: z.string().max(300).nullish(),
  display_name: z.string().max(300).nullish(),
  type: z.string().max(50).nullish(),
  context_length: tokenCount,
  context_window: tokenCount,
  // Mistral names its window `max_context_length`; vLLM-served lists
  // (self-hosted NIM, vLLM gateways) `max_model_len`.
  max_context_length: tokenCount,
  max_model_len: tokenCount,
  // Groq publishes the output ceiling at the top level; OpenRouter under
  // `top_provider` (ADR-125).
  max_completion_tokens: tokenCount,
  top_provider: z.object({ max_completion_tokens: tokenCount }).nullish(),
  active: z.boolean().nullish(),
  // OpenRouter publishes USD PER TOKEN as decimal strings; read as text so the
  // money path stays integer (see usd-per-token-price.utility).
  pricing: z
    .object({
      prompt: priceText,
      completion: priceText,
      input_cache_read: priceText,
      // Per token as well: audio input, cached audio input, image OUTPUT.
      audio: priceText,
      input_audio_cache: priceText,
      image_output: priceText,
      // Long-prompt tiers carry `min_prompt_tokens`; other overrides (time of
      // day) carry none and are ignored. A shape change must not cost the model
      // its base price, so a bad list reads as no list.
      overrides: z
        .array(
          z.object({
            min_prompt_tokens: z.number().int().positive().nullish(),
            prompt: priceText,
            completion: priceText,
            input_cache_read: priceText,
          }),
        )
        .nullish()
        .catch(undefined),
    })
    .nullish(),
  tags: stringList,
  supported_parameters: stringList,
  reasoning: z
    .object({
      supported_efforts: z.array(z.string().max(32)).max(16).nullish(),
      mandatory: z.boolean().nullish().catch(undefined),
    })
    .nullish()
    .catch(undefined),
  architecture: z.object({ input_modalities: stringList, output_modalities: stringList }).nullish(),
  modalities: z.object({ input: stringList, output: stringList }).nullish(),
  // Pollinations reports capabilities as a string list, others as an object.
  capabilities: z
    .union([
      z.object({
        completion_chat: z.boolean().nullish(),
        function_calling: z.boolean().nullish(),
        vision: z.boolean().nullish(),
      }),
      z.array(z.string()),
    ])
    .nullish(),
  input_modalities: stringList,
  output_modalities: stringList,
  metadata: z.object({ context_length: tokenCount, tags: stringList }).nullish(),
});

export const openAICompatibleModelListSchema = z.object({ data: z.array(z.unknown()) });

export const bareModelListSchema = z.array(z.unknown());

export const cohereModelEntrySchema = z.object({
  name: z.string().min(1).max(300),
  endpoints: stringList,
  features: stringList,
  context_length: z.number().int().positive().nullish(),
  is_deprecated: z.boolean().nullish(),
});

export const cohereModelListSchema = z.object({ models: z.array(z.unknown()) });

export const cloudflareModelEntrySchema = z.object({
  name: z.string().min(1).max(300),
  task: z.object({ name: z.string().nullish() }).nullish(),
  // Cloudflare publishes facts as `{ property_id, value }` pairs; the window
  // is `property_id: "context_window"`, its value a decimal string.
  properties: z
    .array(z.object({ property_id: z.string().max(100), value: z.unknown() }))
    .nullish()
    .catch(undefined),
});

export const cloudflareContextWindowSchema = z.union([
  z.number().int().positive(),
  z
    .string()
    .regex(/^[1-9]\d{0,9}$/u)
    .transform(Number),
]);

export const cloudflareModelListSchema = z.object({ result: z.array(z.unknown()) });

export type OpenAICompatibleModelEntry = z.infer<typeof openAICompatibleModelEntrySchema>;
export type CohereModelEntry = z.infer<typeof cohereModelEntrySchema>;
export type CloudflareModelEntry = z.infer<typeof cloudflareModelEntrySchema>;
