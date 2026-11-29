import { z } from 'zod';

export function wholeNumberBetween(min: number, max: number): z.ZodNumber {
  return z.number().int().min(min).max(max);
}
