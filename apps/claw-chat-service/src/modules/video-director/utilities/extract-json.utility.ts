import { JSON_FENCE_PATTERN } from '../constants/video-director.constants';

/** The first complete top-level JSON object in a reply, however much talk or fence surrounds it. */
export function extractJsonObject(reply: string): string | undefined {
  const text = reply.replaceAll(JSON_FENCE_PATTERN, '');
  const start = text.indexOf('{');
  if (start < 0) return undefined;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return undefined;
}

export function parseJsonObject(reply: string): Record<string, unknown> | undefined {
  const raw = extractJsonObject(reply);
  if (raw === undefined) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}
