import {
  anthropicEffortLevelSchema,
  anthropicEffortSchema,
  ollamaThinkingSchema,
} from '../dto/model-effort.dto';

/** The levels an Anthropic listing marks supported; undefined when it says nothing about effort. */
export function parseAnthropicEffortValues(capabilities: unknown): string[] | undefined {
  const parsed = anthropicEffortSchema.safeParse(capabilities);
  return parsed.success
    ? Object.entries(parsed.data.effort)
        .filter(([, level]) => anthropicEffortLevelSchema.safeParse(level).success)
        .map(([name]) => name)
    : undefined;
}

/** The named thinking levels `/api/show` reports; undefined when it reports no thinking block. */
export function parseOllamaEffortValues(body: unknown): string[] | undefined {
  const parsed = ollamaThinkingSchema.safeParse(body);
  return parsed.success
    ? parsed.data.thinking.values.filter((value): value is string => typeof value === 'string')
    : undefined;
}
