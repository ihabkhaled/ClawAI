import { describe, expect, it } from 'vitest';
import { pickRecheckCapability, preferredModelsFor } from '../stt-model-order.utility';
import { preferCandidates } from '../transcription-candidates.utility';

const models = { hardModel: 'gemini-2.5-flash', easyModel: 'gemini-2.5-flash-lite' };
const lite = { provider: 'GEMINI', model: 'models/gemini-2.5-flash-lite' };
const flash = { provider: 'GEMINI', model: 'models/gemini-2.5-flash' };
const profile = (isHard: boolean) => ({
  tag: undefined,
  primary: undefined,
  label: undefined,
  isHard,
});

describe('preferredModelsFor', () => {
  it('asks for the stronger model first for a hard language', () => {
    expect(preferredModelsFor(profile(true), models)).toEqual([
      { provider: 'GEMINI', model: 'gemini-2.5-flash' },
    ]);
  });
  it('keeps flash-lite first for an easy language', () => {
    expect(preferredModelsFor(profile(false), models)).toEqual([
      { provider: 'GEMINI', model: 'gemini-2.5-flash-lite' },
    ]);
  });
  it('puts the catalogue row in front of the normal walk, once', () => {
    expect(preferCandidates([flash], [lite, flash])).toEqual([flash, lite]);
    expect(preferCandidates([lite], [lite, flash])).toEqual([lite, flash]);
  });
});

describe('pickRecheckCapability', () => {
  it('prefers the configured model when it differs from the one that made the transcript', () => {
    expect(pickRecheckCapability([lite, flash], lite, 'gemini-2.5-flash')).toEqual(flash);
  });
  it('uses another model when the configured one made the transcript', () => {
    expect(pickRecheckCapability([flash, lite], flash, 'gemini-2.5-flash')).toEqual(lite);
  });
  it('uses the same model when the catalogue holds only one', () => {
    expect(pickRecheckCapability([lite], lite, 'gemini-2.5-flash')).toEqual(lite);
  });
  it('is undefined for an empty walk', () => {
    expect(pickRecheckCapability([], lite, 'x')).toBeUndefined();
  });
});
