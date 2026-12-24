import { MICRO_USD_PER_CENT } from '../video-quote.constants';

export function microToCentsUp(micro: number): number {
  return Math.ceil(micro / MICRO_USD_PER_CENT);
}

/** Start is pressed by the user only above this price (rule: above $1 by default, an admin setting). */
export function needsStartPress(totalMicro: number, confirmAboveCents: number): boolean {
  return totalMicro > confirmAboveCents * MICRO_USD_PER_CENT;
}
