import { vi } from 'vitest';

import { medianTokensPerSecond } from '../../utilities/deep-research-preflight.utility';
import { ModelSpeedManager } from '../model-speed.manager';

describe('the measured streaming speed', () => {
  beforeEach(() => {
    ModelSpeedManager.forgetAll();
  });

  const sample = (tokens: number, seconds: number) => ({
    outputTokens: tokens,
    latencyMs: seconds * 1000,
  });

  it('is the median of tokens over seconds', () => {
    expect(medianTokensPerSecond([sample(100, 10), sample(300, 10), sample(1000, 10)])).toBe(30);
    expect(medianTokensPerSecond([sample(100, 10), sample(300, 10)])).toBe(20);
    expect(medianTokensPerSecond([])).toBeNull();
  });

  it('is unknown with too few long answers, and measured once for a while', async () => {
    const messages = { recentSpeedSamples: vi.fn().mockResolvedValue([sample(600, 20)]) };
    const speed = new ModelSpeedManager(messages as never);

    await expect(speed.tokensPerSecond('G', 'm')).resolves.toBeNull();
    await speed.tokensPerSecond('G', 'm');
    expect(messages.recentSpeedSamples).toHaveBeenCalledTimes(1);
  });

  it('reads the speed from enough answers, and reads an unreadable table as unknown', async () => {
    const enough = Array.from({ length: 20 }, () => sample(600, 20));
    const messages = { recentSpeedSamples: vi.fn().mockResolvedValue(enough) };
    await expect(new ModelSpeedManager(messages as never).tokensPerSecond('G', 'a')).resolves.toBe(
      30,
    );
    const broken = { recentSpeedSamples: vi.fn().mockRejectedValue(new Error('db')) };
    await expect(
      new ModelSpeedManager(broken as never).tokensPerSecond('G', 'b'),
    ).resolves.toBeNull();
  });
});
