import { describe, expect, it } from 'vitest';

import type { ComposeDto } from '../../dto/compose.dto';
import { assetIdsOf } from '../spec-assets.utility';

function request(kind: string, spec: object): ComposeDto {
  return { userId: 'u1', requestId: 'r1', kind, spec } as unknown as ComposeDto;
}

describe('assetIdsOf', () => {
  it('lists the pictures, the voice and the music of a storyboard once each', () => {
    const ids = assetIdsOf(
      request('motion', {
        scenes: [{ assetId: 'a' }, { heading: 'no picture' }, { assetId: 'b' }, { assetId: 'a' }],
        voiceAssetId: 'v',
        musicAssetId: 'a',
      }),
    );
    expect(ids).toEqual(['a', 'b', 'v']);
  });

  it('lists the clips, the voice and the music of an assembly', () => {
    const ids = assetIdsOf(
      request('assemble', {
        clips: [{ assetId: 'c1' }, { assetId: 'c2' }],
        musicAssetId: 'm',
      }),
    );
    expect(ids).toEqual(['c1', 'c2', 'm']);
  });

  it('is empty for a storyboard that needs no stored file', () => {
    expect(assetIdsOf(request('motion', { scenes: [{ heading: 'x' }] }))).toEqual([]);
  });
});
