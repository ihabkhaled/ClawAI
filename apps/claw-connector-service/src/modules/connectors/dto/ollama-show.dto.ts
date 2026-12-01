import { z } from 'zod';

import {
  OLLAMA_CAPABILITY_MAX_CHARS,
  OLLAMA_CAPABILITY_MAX_ITEMS,
} from '../constants/ollama.constants';

// Inbound contract for Ollama's `POST /api/show` — a THIRD PARTY's response.
// Two things are read. `model_info` carries the model's input window under
// `<arch>.context_length` (e.g. `qwen3.context_length`), with the arch named by
// `general.architecture`. `capabilities` lists what the model can do
// (`completion`, `vision`, `tools`, ...); ollama.com also puts that list on each
// `/api/tags` entry. Everything else is dropped.

export const ollamaCapabilitiesSchema = z.object({
  capabilities: z
    .array(z.string().min(1).max(OLLAMA_CAPABILITY_MAX_CHARS))
    .min(1)
    .max(OLLAMA_CAPABILITY_MAX_ITEMS),
});

export const ollamaShowResponseSchema = z.object({
  model_info: z.record(z.string(), z.unknown()),
});

export const ollamaContextLengthSchema = z.number().int().positive();

export const ollamaArchitectureSchema = z.string().min(1).max(100);
