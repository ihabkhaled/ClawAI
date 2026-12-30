import { z } from 'zod';
import { type ModelTokenPrice } from '../types/plan-affordability.types';

const modelTokenPriceSchema = z.object({
  provider: z.string(),
  model: z.string(),
  costClass: z.string(),
  inputPerMillionMicroUsd: z.number().int().nonnegative(),
  outputPerMillionMicroUsd: z.number().int().nonnegative(),
});

/** One bad row drops that row only. null = not a list, or no row of a non-empty list could be read. */
export function parseModelTokenPrices(data: unknown): ModelTokenPrice[] | null {
  const list = z.array(z.unknown()).safeParse(data);
  if (!list.success) {
    return null;
  }
  const rows = list.data.flatMap((row) => {
    const parsed = modelTokenPriceSchema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  });
  return rows.length === 0 && list.data.length > 0 ? null : rows;
}
