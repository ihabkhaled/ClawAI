import { z } from 'zod';

// invariant(contract): the model kinds a media screen may ask for; CHAT stays on `available-models`.
export const MODELS_BY_KIND_ALLOWED = [
  'AUDIO',
  'IMAGE',
  'VIDEO',
  'TRANSCRIPTION',
  'DECISION',
] as const;

// `GET /connectors/models-by-kind?kinds=IMAGE,VIDEO`. A comma list; an unknown kind is refused, an empty list too.
export const modelsByKindQuerySchema = z.object({
  kinds: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .transform((value) => [...new Set(value.split(',').map((item) => item.trim().toUpperCase()))])
    .pipe(z.array(z.enum(MODELS_BY_KIND_ALLOWED)).min(1).max(MODELS_BY_KIND_ALLOWED.length)),
});
export type ModelsByKindQueryDto = z.infer<typeof modelsByKindQuerySchema>;
