/* oxlint-disable security/detect-object-injection -- the key is a DigitSystem, a closed list of three */
import {
  ANY_DIGIT,
  DIGIT_GROUP,
  DIGIT_LANGUAGE_DEFAULTS,
  DIGIT_RUNS,
  DIGIT_ZEROES,
  GROUP_MARKS,
} from './scene.constants';
import type { DigitSystem, SceneInput } from './scene.types';

function systemOf(char: string): DigitSystem {
  const code = char.codePointAt(0) ?? 0;
  if (code >= DIGIT_ZEROES.arab && code < DIGIT_ZEROES.arab + DIGIT_RUNS) {
    return 'arab';
  }
  return code >= DIGIT_ZEROES.arabext && code < DIGIT_ZEROES.arabext + DIGIT_RUNS
    ? 'arabext'
    : 'latn';
}

/**
 * The one digit system of a whole video: the one most of its own text already uses; when the text has no
 * digit at all, the language decides (Arabic and Persian use their own, everything else Latin).
 */
export function detectDigits(texts: readonly string[], language: string): DigitSystem {
  const counts: Record<DigitSystem, number> = { latn: 0, arab: 0, arabext: 0 };
  for (const text of texts) {
    for (const digit of text.match(ANY_DIGIT) ?? []) {
      counts[systemOf(digit)] += 1;
    }
  }
  const [best, bestCount] = (Object.entries(counts) as [DigitSystem, number][]).reduce(
    (top, entry) => (entry[1] > top[1] ? entry : top),
    ['latn', 0] as [DigitSystem, number],
  );
  if (bestCount > 0) {
    return best;
  }
  const base = language.toLowerCase().split('-')[0] ?? '';
  return DIGIT_LANGUAGE_DEFAULTS.get(base) ?? 'latn';
}

/** Every digit of the text in one system; the decimal and thousands marks follow the Arabic ones when the digits are. */
export function applyDigits(text: string, system: DigitSystem): string {
  const zero = DIGIT_ZEROES[system];
  const mapped = text.replaceAll(ANY_DIGIT, (digit) =>
    String.fromCodePoint(zero + (digit.codePointAt(0) ?? 0) - DIGIT_ZEROES[systemOf(digit)]),
  );
  return system === 'latn'
    ? mapped
    : mapped.replaceAll(DIGIT_GROUP, (mark) => GROUP_MARKS.get(mark) ?? mark);
}

/** The same value with every text inside it (headings, items, chart labels, a figure) in one digit system. */
export function localiseStrings<T>(value: T, system: DigitSystem, depth = 0): T {
  if (typeof value === 'string') {
    return applyDigits(value, system) as T;
  }
  if (depth > 4 || value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((entry: unknown) => localiseStrings(entry, system, depth + 1)) as T;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, localiseStrings(entry, system, depth + 1)]),
  ) as T;
}

/** The scene with the texts it shows (not its id or picture name) in one digit system. */
export function localiseScene(scene: SceneInput, system: DigitSystem): SceneInput {
  return {
    ...scene,
    heading: scene.heading === undefined ? undefined : applyDigits(scene.heading, system),
    body: scene.body === undefined ? undefined : applyDigits(scene.body, system),
    items: localiseStrings(scene.items, system),
    value: localiseStrings(scene.value, system),
    chart: localiseStrings(scene.chart, system),
  };
}

/** Every text a scene shows, for counting digits. */
export function textsOfScene(scene: {
  heading?: string | undefined;
  body?: string | undefined;
  items?: readonly unknown[] | undefined;
  value?: unknown;
  chart?: unknown;
}): string[] {
  const found: string[] = [];
  const walk = (value: unknown, depth: number): void => {
    if (typeof value === 'string') {
      found.push(value);
    } else if (depth < 4 && value !== null && typeof value === 'object') {
      for (const entry of Object.values(value)) {
        walk(entry, depth + 1);
      }
    }
  };
  walk([scene.heading, scene.body, scene.items, scene.value, scene.chart], 0);
  return found;
}
