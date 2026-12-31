import {
  DEEP_COPY_MIN_SAMPLES,
  DEEP_COPY_SAMPLE_EVERY,
  DEEP_COPY_SHINGLE_WORDS,
} from '../constants/deep-evidence.constants';

const WORD_BREAK = /[^\p{L}\p{N}]+/u;

/** FNV-1a: a small, stable number for one run of words. Not a security hash. */
function hashOf(text: string): number {
  let hash = 0x81_1c_9d_c5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ (text.codePointAt(index) ?? 0), 0x01_00_01_93) >>> 0;
  }
  return hash;
}

/** A sample of the word runs of a text. The same run is always kept or always dropped, so two texts compare. */
export function textSamplesOf(text: string): Set<number> {
  const words = text
    .toLowerCase()
    .split(WORD_BREAK)
    .filter((word) => word !== '');
  const samples = new Set<number>();
  for (let start = 0; start + DEEP_COPY_SHINGLE_WORDS <= words.length; start += 1) {
    const hash = hashOf(words.slice(start, start + DEEP_COPY_SHINGLE_WORDS).join(' '));
    if (hash % DEEP_COPY_SAMPLE_EVERY === 0) {
      samples.add(hash);
    }
  }
  return samples;
}

/**
 * Remembers the texts given so far and names the earlier one a new text is mostly the same as, else null.
 * `overlapPercent` is the shared part of the LONGER of the two, so a page that wraps a source in much text of its
 * own does not count; 100 turns the check off. Linear in the total text. A short text is never a copy.
 */
export function originFinder(overlapPercent: number): (text: string, id: number) => number | null {
  const owners = new Map<number, number>();
  const kept = new Map<number, number>();
  return (text, id) => {
    if (overlapPercent >= 100) {
      return null;
    }
    const samples = textSamplesOf(text);
    if (samples.size < DEEP_COPY_MIN_SAMPLES) {
      return null;
    }
    const shared = new Map<number, number>();
    for (const sample of samples) {
      const owner = owners.get(sample);
      if (owner !== undefined) {
        shared.set(owner, (shared.get(owner) ?? 0) + 1);
      }
    }
    const origin = [...shared].find(
      ([owner, count]) =>
        count * 100 >= overlapPercent * Math.max(samples.size, kept.get(owner) ?? 0),
    );
    if (origin !== undefined) {
      return origin[0];
    }
    kept.set(id, samples.size);
    for (const sample of samples) {
      if (!owners.has(sample)) {
        owners.set(sample, id);
      }
    }
    return null;
  };
}
