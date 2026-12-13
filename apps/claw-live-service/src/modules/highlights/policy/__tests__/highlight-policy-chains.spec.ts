import { HighlightModelApiStyle, type HighlightPlatformModelRef } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { seededPolicy } from '../../jobs/__tests__/fixtures/highlight-world.fixture';
import { highlightPolicyChains } from '../utilities/highlight-policy-chains.utility';

const entry: HighlightPlatformModelRef = {
  connector: 'GEMINI',
  model: 'gemini-3.5-flash',
  style: HighlightModelApiStyle.OPENAI_COMPAT,
};

function withSpeech(
  speech?: HighlightPlatformModelRef[],
  speechClip?: HighlightPlatformModelRef[],
) {
  const config = seededPolicy({ featureEnabled: false });
  return {
    ...config,
    platformModelChains: {
      ...config.platformModelChains,
      ...(speech === undefined ? {} : { speech }),
      ...(speechClip === undefined ? {} : { speechClip }),
    },
  };
}

describe('highlightPolicyChains', () => {
  it('lists the speech chains as empty, audio-checked chains when the policy has none', () => {
    const chains = highlightPolicyChains(withSpeech(), null);
    expect(chains.map((chain) => chain.path)).toEqual([
      'platformModelChains.vision',
      'platformModelChains.text',
      'platformModelChains.speech',
      'platformModelChains.speechClip',
    ]);
    const speech = chains.slice(2);
    expect(speech.every((chain) => chain.needsAudio === true && chain.needsVision === false)).toBe(
      true,
    );
    expect(speech.every((chain) => chain.next.length === 0 && chain.saved.length === 0)).toBe(true);
  });

  it('puts the new entries next to the saved ones, so an unchanged one is never asked about', () => {
    const saved = withSpeech([entry]);
    const next = withSpeech([entry], [entry]);
    const chains = highlightPolicyChains(next, saved);
    expect(chains[2]).toMatchObject({ next: [entry], saved: [entry] });
    expect(chains[3]).toMatchObject({ next: [entry], saved: [] });
  });

  it('never asks for audio on the vision or text chain', () => {
    const [vision, text] = highlightPolicyChains(withSpeech(), null);
    expect(vision?.needsAudio).toBeUndefined();
    expect(text?.needsAudio).toBeUndefined();
  });
});
