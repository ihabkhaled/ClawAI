import {
  sharedTokenCount,
  significantTokens,
} from '../../research/utilities/thread-memory.utility';
import {
  DEEP_AGREEMENT_MAX_SOURCES,
  DEEP_AGREEMENT_MIN_SHARED,
} from '../constants/deep-evidence.constants';

export type DeepAgreementSource = {
  id: number;
  host: string;
  /** What a model wrote down from the page; a source without a note is compared with nothing. */
  text: string;
  /** Set when the source repeats another one: a copy is not a second witness. */
  originId?: number | undefined;
};

export type DeepAgreement = {
  corroboratedBy: Map<number, number[]>;
  differsFrom: Map<number, number[]>;
};

const NUMBER = /\p{Nd}[\p{Nd}.,]{0,18}/gu;

const numbersOf = (text: string): Set<string> =>
  new Set(
    [...text.matchAll(NUMBER)].map(([value]) => value.replaceAll(',', '').replace(/\.$/u, '')),
  );

const isSubset = (part: ReadonlySet<string>, whole: ReadonlySet<string>): boolean =>
  [...part].every((value) => whole.has(value));

const add = (map: Map<number, number[]>, key: number, value: number): void => {
  map.set(key, [...(map.get(key) ?? []), value]);
};

/**
 * Which notes of different sites state the same thing, and which state it with other figures. Decided in code from
 * shared words, so it is conservative: two languages never match, and nothing marked does not mean unsupported.
 */
export function agreementsOf(sources: readonly DeepAgreementSource[]): DeepAgreement {
  const found: DeepAgreement = { corroboratedBy: new Map(), differsFrom: new Map() };
  const rows = sources.slice(0, DEEP_AGREEMENT_MAX_SOURCES).map((source) => ({
    ...source,
    words: new Set([...significantTokens(source.text)].filter((word) => !/\p{Nd}/u.test(word))),
    numbers: numbersOf(source.text),
  }));
  for (const [position, left] of rows.entries()) {
    for (const right of rows.slice(position + 1)) {
      if (left.host === right.host || (left.originId ?? left.id) === (right.originId ?? right.id)) {
        continue;
      }
      const needed = Math.max(
        DEEP_AGREEMENT_MIN_SHARED,
        Math.ceil(Math.min(left.words.size, right.words.size) / 2),
      );
      if (sharedTokenCount(left.words, right.words) < needed) {
        continue;
      }
      const differ =
        left.numbers.size > 0 &&
        right.numbers.size > 0 &&
        ![...left.numbers].some((value) => right.numbers.has(value));
      // A shared year does not make "5 billion in 2026" agree with "9 billion in 2026": one side's figures must all
      // be in the other's. Figures that only overlap prove neither agreement nor conflict, so nothing is marked.
      if (
        !differ &&
        !isSubset(left.numbers, right.numbers) &&
        !isSubset(right.numbers, left.numbers)
      ) {
        continue;
      }
      const map = differ ? found.differsFrom : found.corroboratedBy;
      add(map, left.id, right.id);
      add(map, right.id, left.id);
    }
  }
  return found;
}

/** Pairs of sources that give different figures. */
export const conflictCountOf = (agreement: DeepAgreement): number =>
  [...agreement.differsFrom.values()].reduce((total, list) => total + list.length, 0) / 2;
