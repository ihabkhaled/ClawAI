import { type ModelCostVersion } from '../../../generated/prisma';
import { toModelCostSnapshot } from '../utilities/model-cost-record.utility';

// A model priced only per artifact (a picture, a second of audio or video, a character of speech) is PRICED
// without token rates. The admin price form publishes exactly that for an image or speech model; before this
// it read as UNPRICED and the wallet refused it, however the price was set.

function record(overrides: Partial<ModelCostVersion>): ModelCostVersion {
  return {
    id: 'row-1',
    provider: 'GROK',
    modelKey: 'grok-imagine-video-2',
    version: 1,
    currency: 'USD',
    inputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: null,
    cachedInputPerMillionMicroUsd: null,
    audioInputPerMillionMicroUsd: null,
    cachedAudioInputPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    reasoningPerMillionMicroUsd: null,
    imagePerUnitMicroUsd: null,
    audioPerUnitMicroUsd: null,
    videoPerUnitMicroUsd: null,
    toolCallPerUnitMicroUsd: null,
    searchCallPerUnitMicroUsd: null,
    ttsPerCharacterMicroUsd: null,
    longContextThresholdTokens: null,
    longContextInputPerMillionMicroUsd: null,
    longContextCachedInputPerMillionMicroUsd: null,
    longContextOutputPerMillionMicroUsd: null,
    costClass: 'STANDARD',
    isAdminOverride: true,
    effectiveFrom: new Date('2026-12-24T00:00:00.000Z'),
    lastVerifiedAt: null,
    source: 'ADMIN_OVERRIDE',
    isActive: true,
    localComputeOwnership: null,
    ...overrides,
  } as unknown as ModelCostVersion;
}

describe('toModelCostSnapshot, per-artifact pricing', () => {
  it.each([
    ['a second of video', { videoPerUnitMicroUsd: 70_000n }],
    ['a picture', { imagePerUnitMicroUsd: 40_000n }],
    ['a second of transcribed audio', { audioPerUnitMicroUsd: 12n }],
    ['a character of speech', { ttsPerCharacterMicroUsd: 15n }],
  ])('is priced with only a price for %s', (_name, overrides) => {
    expect(toModelCostSnapshot(record(overrides)).isPriced).toBe(true);
  });

  it('stays UNPRICED with no rate at all, never free', () => {
    expect(toModelCostSnapshot(record({})).isPriced).toBe(false);
  });

  it('stays UNPRICED when the only per-unit price is zero', () => {
    expect(toModelCostSnapshot(record({ videoPerUnitMicroUsd: 0n })).isPriced).toBe(false);
  });

  it('stays UNPRICED for a tool or search price alone: those are extras, not a price for the model', () => {
    expect(toModelCostSnapshot(record({ searchCallPerUnitMicroUsd: 10_000n })).isPriced).toBe(
      false,
    );
    expect(toModelCostSnapshot(record({ toolCallPerUnitMicroUsd: 10_000n })).isPriced).toBe(false);
  });

  it('is still priced by tokens as before', () => {
    expect(
      toModelCostSnapshot(
        record({ inputPerMillionMicroUsd: 1_000_000n, outputPerMillionMicroUsd: 2_000_000n }),
      ).isPriced,
    ).toBe(true);
    expect(toModelCostSnapshot(record({ inputPerMillionMicroUsd: 1_000_000n })).isPriced).toBe(
      false,
    );
  });
});
