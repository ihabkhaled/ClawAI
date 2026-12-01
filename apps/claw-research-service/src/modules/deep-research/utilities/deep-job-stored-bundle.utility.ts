import { z } from 'zod';

import type { EvidenceBundle } from '../../research/types/evidence-bundle.types';

const bundleShapeSchema = z.object({
  intent: z.string(),
  items: z.array(z.unknown()),
  warnings: z.array(z.string()),
});

const isBundle = (value: unknown): value is EvidenceBundle =>
  bundleShapeSchema.safeParse(value).success;

/** The run's stored bundle; null for a run that has none (`{}`). */
export function storedBundleOf(stored: unknown): EvidenceBundle | null {
  return isBundle(stored) ? stored : null;
}
