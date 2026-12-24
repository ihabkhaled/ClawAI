import { allocateSeconds } from '../motion-seconds.utility';

describe('allocateSeconds', () => {
  it('sums to the total and follows the weights', () => {
    const result = allocateSeconds([2, 4, 4], 20, 1, 30);
    expect(result).toEqual([4, 8, 8]);
  });

  it('keeps every scene inside the limits', () => {
    const result = allocateSeconds([1, 1, 100], 15, 2, 8);
    expect(result?.reduce((a, b) => a + b, 0)).toBe(15);
    expect(result?.every((value) => value >= 2 && value <= 8)).toBe(true);
  });

  it('survives bad weights', () => {
    const result = allocateSeconds([Number.NaN, -3, 0], 9, 1, 30);
    expect(result?.reduce((a, b) => a + b, 0)).toBe(9);
  });

  it('is null when no split exists', () => {
    expect(allocateSeconds([1, 1, 1], 2, 1, 30)).toBeNull();
    expect(allocateSeconds([1], 60, 1, 30)).toBeNull();
    expect(allocateSeconds([], 5, 1, 30)).toBeNull();
  });
});
