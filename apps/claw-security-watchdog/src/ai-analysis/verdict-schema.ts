import type { WatchdogVerdict } from './types';

/** Thrown by `parseWatchdogVerdict`/`validateWatchdogVerdict` for any shape or parse failure. */
export class WatchdogVerdictParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WatchdogVerdictParseError';
  }
}

const RECOMMENDED_ACTIONS: ReadonlySet<string> = new Set(['none', 'alert', 'auto-act']);

/**
 * Finds the first top-level `{ ... }` JSON object in `text`, scanning once, left to right, and
 * tracking brace depth and string-literal state so a brace inside a quoted string is never
 * counted. Deliberately not a regular expression: a quantified-tail pattern retried across an
 * arbitrarily long model response is exactly the ReDoS shape this codebase has been burned by
 * before (`docs/04-backend/service-guide-routing.md` / CLAUDE.md note "text is read in one pass,
 * never by a backtracking pattern") — a model can return megabytes of chatty prose around the
 * JSON object, and this must stay linear in that length regardless.
 */
export function extractFirstJsonObject(text: string): string | null {
  const openIndex = text.indexOf('{');
  if (openIndex === -1) return null;

  let depth = 0;
  let insideString = false;
  let isEscaped = false;

  for (let index = openIndex; index < text.length; index += 1) {
    // `index` is this loop's own bounded counter, never a request-derived key.
    // eslint-disable-next-line security/detect-object-injection
    const character = text[index];

    if (insideString) {
      if (isEscaped) {
        isEscaped = false;
      } else if (character === '\\') {
        isEscaped = true;
      } else if (character === '"') {
        insideString = false;
      }
      continue;
    }

    if (character === '"') {
      insideString = true;
      continue;
    }
    if (character === '{') {
      depth += 1;
    } else if (character === '}') {
      depth -= 1;
      if (depth === 0) {
        return text.slice(openIndex, index + 1);
      }
    }
  }

  return null;
}

/**
 * Validates that `value` is a well-formed {@link WatchdogVerdict}. No `zod` here: this service
 * does not depend on it (only `mongodb` and `pino` are declared dependencies — see
 * `package.json`), and adding a new third-party dependency is outside this module's scope, so
 * validation is plain, explicit field checks instead.
 */
export function validateWatchdogVerdict(value: unknown): WatchdogVerdict {
  if (typeof value !== 'object' || value === null) {
    throw new WatchdogVerdictParseError('verdict must be a JSON object');
  }

  const { isLikelyRealThreat, confidence, explanation, recommendedAction } = value as Record<
    string,
    unknown
  >;

  if (typeof isLikelyRealThreat !== 'boolean') {
    throw new WatchdogVerdictParseError('isLikelyRealThreat must be a boolean');
  }
  if (
    typeof confidence !== 'number' ||
    !Number.isFinite(confidence) ||
    confidence < 0 ||
    confidence > 1
  ) {
    throw new WatchdogVerdictParseError('confidence must be a finite number in [0, 1]');
  }
  if (typeof explanation !== 'string' || explanation.trim().length === 0) {
    throw new WatchdogVerdictParseError('explanation must be a non-empty string');
  }
  if (typeof recommendedAction !== 'string' || !RECOMMENDED_ACTIONS.has(recommendedAction)) {
    throw new WatchdogVerdictParseError(
      'recommendedAction must be one of "none" | "alert" | "auto-act"',
    );
  }

  return {
    isLikelyRealThreat,
    confidence,
    explanation,
    recommendedAction: recommendedAction as WatchdogVerdict['recommendedAction'],
  };
}

/**
 * Extracts and validates a {@link WatchdogVerdict} out of a model's raw text completion. Throws
 * {@link WatchdogVerdictParseError} on any failure (no JSON object found, malformed JSON, or a
 * shape that fails validation) — `pipeline.ts`'s `runRole` treats that identically to a network
 * failure and falls through to the next configured fallback model.
 */
export function parseWatchdogVerdict(rawOutput: string): WatchdogVerdict {
  const jsonSpan = extractFirstJsonObject(rawOutput);
  if (jsonSpan === null) {
    throw new WatchdogVerdictParseError('model output did not contain a JSON object');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonSpan);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new WatchdogVerdictParseError(`model output JSON was not parseable: ${reason}`);
  }

  return validateWatchdogVerdict(parsed);
}
