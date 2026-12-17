/**
 * The fetch chain keeps 32,000 characters of a JSON body, so a long list arrives cut in the middle. This returns every
 * object of the array under `arrayKey` that is complete, parsed one by one; a half object at the cut is dropped.
 * Strings are skipped correctly (a brace inside a string does not count). Linear in the text, no recursion.
 */
export function completeObjectsOfArray(text: string, arrayKey: string, max: number): unknown[] {
  const keyAt = text.indexOf(`"${arrayKey}"`);
  if (keyAt === -1) {
    return [];
  }
  const open = text.indexOf('[', keyAt);
  if (open === -1) {
    return [];
  }
  const objects: unknown[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let index = open + 1; index < text.length && objects.length < max; index += 1) {
    const char = text.charAt(index);
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
    } else if (char === '{') {
      start = depth === 0 ? index : start;
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0 && start !== -1) {
        pushParsed(objects, text.slice(start, index + 1));
        start = -1;
      }
    } else if (char === ']' && depth === 0) {
      break;
    }
  }
  return objects;
}

function pushParsed(into: unknown[], source: string): void {
  try {
    into.push(JSON.parse(source) as unknown);
  } catch {
    // An object that is not valid JSON is skipped, never repaired.
  }
}

/** Parses a whole JSON body, or null. */
export function parseJsonOrNull(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
