// The session column is a bigint; the resolved charge carries the rate as a number.
export function toScaledRate(rate: number | null): bigint | null {
  return rate === null ? null : BigInt(rate);
}
