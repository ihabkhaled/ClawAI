import { OLLAMA_VISION_CAPABILITY } from '../constants/ollama.constants';
import { ollamaCapabilitiesSchema } from '../dto/ollama-show.dto';
import type { ModelCapabilities } from '../types/connectors.types';

/**
 * The capability list Ollama itself reports, from a `/api/tags` entry or a `/api/show` body.
 * Undefined when it reports none: an old server, an error body, an empty or malformed list.
 */
export function parseOllamaCapabilities(body: unknown): readonly string[] | undefined {
  const parsed = ollamaCapabilitiesSchema.safeParse(body);
  return parsed.success ? parsed.data.capabilities : undefined;
}

/**
 * Whether a model reads images, from Ollama's own report alone and never from its name. With no
 * report the row is created blind and a stored row keeps its flag (`visionUnreported`).
 */
export function ollamaVisionFields(
  capabilities: readonly string[] | undefined,
): Pick<ModelCapabilities, 'supportsVision' | 'visionUnreported'> {
  return capabilities === undefined
    ? { supportsVision: false, visionUnreported: true }
    : { supportsVision: capabilities.includes(OLLAMA_VISION_CAPABILITY) };
}
