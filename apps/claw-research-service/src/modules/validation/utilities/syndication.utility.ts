import {
  SYNDICATION_CONTAINMENT_THRESHOLD,
  SYNDICATION_MAX_SHINGLES,
  SYNDICATION_MIN_SHINGLES,
  SYNDICATION_SHINGLE_WORDS,
} from '../constants/text.constants';
import { normaliseText, wordsOf } from './research-text.utility';
import { baseScoreOf, sourceClassOf } from './source-score.utility';
import type { ShingledItem, SyndicationCluster, ValidationItem } from '../types/validation.types';

/** FNV-1a, 32 bit: one number per shingle. */
function hashOf(text: string): number {
  let hash = 0x81_1c_9d_c5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ (text.codePointAt(index) ?? 0), 0x01_00_01_93);
  }
  return hash >>> 0;
}

/** Hashes of every run of `SYNDICATION_SHINGLE_WORDS` words, capped. */
export function shinglesOf(text: string): Set<number> {
  const words = wordsOf(normaliseText(text));
  const shingles = new Set<number>();
  const last = Math.min(words.length - SYNDICATION_SHINGLE_WORDS + 1, SYNDICATION_MAX_SHINGLES);
  for (let start = 0; start < last; start += 1) {
    shingles.add(hashOf(words.slice(start, start + SYNDICATION_SHINGLE_WORDS).join(' ')));
  }
  return shingles;
}

/** Share of the smaller set found in the larger one; 0 when either is too small to judge. */
export function containmentOf(left: ReadonlySet<number>, right: ReadonlySet<number>): number {
  const [small, large] = left.size <= right.size ? [left, right] : [right, left];
  if (small.size < SYNDICATION_MIN_SHINGLES) {
    return 0;
  }
  let shared = 0;
  for (const shingle of small) {
    if (large.has(shingle)) {
      shared += 1;
    }
  }
  return shared / small.size;
}

function sameText(left: ShingledItem, right: ShingledItem): boolean {
  return (
    (left.item.contentHash !== undefined && left.item.contentHash === right.item.contentHash) ||
    containmentOf(left.shingles, right.shingles) >= SYNDICATION_CONTAINMENT_THRESHOLD
  );
}

/**
 * Sources grouped by text (plan B5). Containment of 5-word shingles, not simhash:
 * a syndicated story wrapped in another site's menus keeps its words but moves a
 * simhash far. Every source is in exactly one cluster; a lone source is its own.
 */
export function clusterSyndicated(items: readonly ValidationItem[]): SyndicationCluster[] {
  const groups: ShingledItem[][] = [];
  for (const item of items) {
    const entry: ShingledItem = { item, shingles: shinglesOf(item.snippet) };
    const matching = groups.filter((group) => group.some((other) => sameText(entry, other)));
    const [first, ...rest] = matching;
    if (first === undefined) {
      groups.push([entry]);
      continue;
    }
    first.push(entry);
    // A source that matches two groups joins them: they carry one text.
    for (const other of rest) {
      first.push(...other);
      groups.splice(groups.indexOf(other), 1);
    }
  }
  return groups.map((group, index) =>
    toCluster(
      group.map(({ item }) => item),
      index,
    ),
  );
}

function toCluster(members: ValidationItem[], index: number): SyndicationCluster {
  const representative = representativeOf(members);
  const others = members.filter((member) => member !== representative);
  return {
    id: `c${String(index + 1)}`,
    representativeItemId: representative?.id ?? '',
    itemIds: [representative, ...others].flatMap((member) =>
      member === undefined ? [] : [member.id],
    ),
  };
}

/** The earliest dated copy; with no dates, the most authoritative publisher (rank order on a tie). */
function representativeOf(members: readonly ValidationItem[]): ValidationItem | undefined {
  const dated = members
    .map((member) => ({ member, at: Date.parse(member.publishedAt ?? '') }))
    .filter(({ at }) => !Number.isNaN(at))
    .sort((left, right) => left.at - right.at);
  const weight = (member: ValidationItem): number => baseScoreOf(sourceClassOf(member));
  return dated[0]?.member ?? [...members].sort((left, right) => weight(right) - weight(left))[0];
}
