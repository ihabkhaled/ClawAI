import { OutputOrigin } from '../output-origin.enum';
import { VerifyCheck } from '../verify-check.enum';
import { failed } from '../verify-failure.error';
import type { ExpectedCounts, ExpectedOutput, OutputFacts, VerifyLimits } from '../verify.types';
import { textSlices } from './turn.utility';

const COUNT_KEYS: readonly (keyof ExpectedCounts)[] = [
  'rows',
  'pages',
  'slides',
  'sheets',
  'entries',
];

const CODE_POINTS = 0x11_00_00; // invariant(wire): size of Unicode
const LETTER = /[\p{L}\p{N}]/u;

/** How often each code point occurs, compared as NFKC lower case. */
async function countCharacters(
  text: string,
  signal: AbortSignal | undefined,
): Promise<Uint32Array> {
  const counts = new Uint32Array(CODE_POINTS);
  for await (const slice of textSlices(text, signal)) {
    for (const character of slice.normalize('NFKC').toLowerCase()) {
      Atomics.add(counts, character.codePointAt(0) ?? 0, 1);
    }
  }
  return counts;
}

/**
 * Share of the source's letters and digits found in the output, in any order: a PDF may hand
 * right-to-left text back reordered or unspaced. Counted in slices: both texts can be tens of
 * megabytes, and the host serves other work meanwhile.
 */
export async function textCoveragePercent(
  source: string,
  output: string,
  signal?: AbortSignal,
): Promise<number> {
  const wanted = await countCharacters(source, signal);
  const kept = await countCharacters(output, signal);
  let total = 0;
  let found = 0;
  for (const [code, count] of wanted.entries()) {
    if (count > 0 && LETTER.test(String.fromCodePoint(code))) {
      total += count;
      found += Math.min(count, kept.at(code) ?? 0);
    }
  }
  return total === 0 ? 100 : Math.floor((found / total) * 100);
}

function assertCounts(facts: OutputFacts, expected: ExpectedOutput): void {
  const sizes = new Map<keyof ExpectedCounts, number | undefined>([
    ['rows', facts.rows],
    ['pages', facts.pages],
    ['slides', facts.slides],
    ['sheets', facts.sheets],
    ['entries', facts.entries?.length],
  ]);
  const wantedCounts = new Map(Object.entries(expected.counts ?? {}));
  for (const what of COUNT_KEYS) {
    const wanted = wantedCounts.get(what);
    const got = sizes.get(what);
    // What this format cannot show (pages of a DOCX) is unknown, not zero.
    if (wanted !== undefined && got !== undefined && got < wanted) {
      throw failed(VerifyCheck.INCOMPLETE, { what, expected: wanted, got });
    }
  }
}

function mismatch(what: string, expected: number, got: number): never {
  throw failed(VerifyCheck.FIDELITY, { what, expected, got });
}

/** Layer 3: the counts asked for are there, and a conversion kept what the source held. */
export async function assertFidelity(
  facts: OutputFacts,
  expected: ExpectedOutput,
  limits: VerifyLimits,
  signal: AbortSignal,
): Promise<void> {
  assertCounts(facts, expected);
  const { source } = expected;
  if (expected.origin !== OutputOrigin.CONVERT || source === undefined) {
    return;
  }
  const exact = [
    ['rows', source.rowCount, facts.rows],
    ['columns', source.columnCount, facts.columns],
    ['pages', source.pageCount, facts.pages],
  ] as const;
  for (const [what, wanted, got] of exact) {
    // A target that has no such thing (rows of a PDF) is not compared.
    if (wanted !== undefined && got !== undefined && got !== wanted) {
      mismatch(what, wanted, got);
    }
  }
  if (source.entryNames !== undefined) {
    const present = new Set(facts.entries);
    const kept = source.entryNames.filter((name) => present.has(name)).length;
    if (kept !== source.entryNames.length) {
      mismatch('entries', source.entryNames.length, kept);
    }
  }
  if (source.text !== undefined && facts.entries === undefined) {
    const coverage = await textCoveragePercent(source.text, facts.text, signal);
    if (coverage < limits.minTextCoveragePercent) {
      mismatch('text_percent', limits.minTextCoveragePercent, coverage);
    }
  }
}
