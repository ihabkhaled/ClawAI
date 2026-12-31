import { z } from 'zod';
import { type ModelTokenPrice } from '../types/plan-affordability.types';

const modelTokenPriceSchema = z.object({
  provider: z.string(),
  model: z.string(),
  costClass: z.string(),
  inputPerMillionMicroUsd: z.number().int().nonnegative(),
  outputPerMillionMicroUsd: z.number().int().nonnegative(),
});

// A row whose price cannot be read still names its model, so the rule can hide it instead of forgetting it.
const unreadablePriceSchema = z.object({
  provider: z.string(),
  model: z.string(),
  costClass: z.string().catch(''),
  inputPerMillionMicroUsd: z.unknown().transform(() => null),
  outputPerMillionMicroUsd: z.unknown().transform(() => null),
});

/**
 * A row with an unreadable price is kept without one; a row that names no model is dropped. null = no price could be
 * read at all: not a list, an empty list, or no good row.
 */
export function parseModelTokenPrices(data: unknown): ModelTokenPrice[] | null {
  const list = z.array(z.unknown()).safeParse(data);
  if (!list.success) {
    return null;
  }
  if (!list.data.some((row) => modelTokenPriceSchema.safeParse(row).success)) {
    return null;
  }
  return list.data.flatMap((row) => {
    const parsed = z.union([modelTokenPriceSchema, unreadablePriceSchema]).safeParse(row);
    return parsed.success ? [parsed.data] : [];
  });
}
