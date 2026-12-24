/* oxlint-disable security/detect-object-injection -- indexes are positions inside arrays this file sized itself */
/** Whole seconds per scene that follow the model's weights, sum to `total`, and stay in [min, max]. Null when no such split exists. */
export const allocateSeconds = (
  weights: readonly number[],
  total: number,
  min: number,
  max: number,
): number[] | null => {
  const count = weights.length;
  if (count === 0 || count * min > total || count * max < total) return null;
  const safe = weights.map((weight) => (Number.isFinite(weight) && weight > 0 ? weight : min));
  const sum = safe.reduce((acc, weight) => acc + weight, 0);
  const ideal = safe.map((weight) => (weight * total) / sum);
  const seconds = ideal.map((value) => Math.min(max, Math.max(min, Math.floor(value))));
  let diff = total - seconds.reduce((acc, value) => acc + value, 0);
  while (diff !== 0) {
    const step = diff > 0 ? 1 : -1;
    let pick = -1;
    let best = Number.POSITIVE_INFINITY;
    for (let index = 0; index < count; index += 1) {
      const value = seconds[index] ?? min;
      if (step > 0 ? value >= max : value <= min) continue;
      const score = step > 0 ? -((ideal[index] ?? 0) - value) : (ideal[index] ?? 0) - value;
      if (score < best) {
        best = score;
        pick = index;
      }
    }
    if (pick < 0) return null;
    seconds[pick] = (seconds[pick] ?? min) + step;
    diff -= step;
  }
  return seconds;
};
