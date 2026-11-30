import {
  type ModelCostSeedCorrection,
  type ModelCostSeedEntry,
} from '../types/model-cost-seed.types';

/**
 * Patches the listed rates onto their base entries and marks each one `supersedesSeededPrice`,
 * so an install that already holds the old seeded price gets a new version of it. A correction
 * naming no base entry is a typo and fails loudly at boot and in the specs.
 */
export function applySeedCorrections(
  base: readonly ModelCostSeedEntry[],
  corrections: readonly ModelCostSeedCorrection[],
): readonly ModelCostSeedEntry[] {
  const pending = new Map(
    corrections.map((correction) => [`${correction.provider}:${correction.modelKey}`, correction]),
  );
  const corrected = base.map((entry) => {
    const key = `${entry.provider}:${entry.modelKey}`;
    const correction = pending.get(key);
    if (correction === undefined) {
      return entry;
    }
    pending.delete(key);
    return Object.freeze({ ...entry, ...correction.rates, supersedesSeededPrice: true });
  });
  if (pending.size > 0) {
    throw new Error(`seed correction without a base entry: ${[...pending.keys()].join(', ')}`);
  }
  return corrected;
}
