import { HighlightStage } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { HIGHLIGHT_CAPTION_CORRECTION_CALL_MAX_OUTPUT_TOKENS } from '../../contracts/constants/highlight-model-call.constants';
import {
  HIGHLIGHT_CAPTION_CORRECTION_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_CAPTION_CORRECTION_REQUEST_PREFIX,
} from '../../render/constants/highlight-caption-correction.constants';
import { HIGHLIGHT_PLATFORM_OPERATIONS } from '../constants/highlight-gateway-operations.constants';
import { HighlightPlatformOperation } from '../enums/highlight-platform-operation.enum';
import { HighlightGatewayRequestIdManager } from '../managers/highlight-gateway-request-id.manager';

function build(hasClip: boolean) {
  const hasClipQuery = vi.fn().mockResolvedValue(hasClip);
  const manager = new HighlightGatewayRequestIdManager({
    hasClip: hasClipQuery,
    findWorkUnit: vi.fn(),
  } as never);
  return { manager, hasClipQuery };
}

describe('the caption correction operation (ADR-303)', () => {
  const spec = HIGHLIGHT_PLATFORM_OPERATIONS[HighlightPlatformOperation.CAPTION_CORRECTION];

  it('is a RENDER text call with the render stage’s own prefix and output bound', () => {
    expect(spec.stage).toBe(HighlightStage.RENDER);
    expect(spec.requestPrefix).toBe('hlk');
    expect(spec.requestPrefix).toBe(HIGHLIGHT_CAPTION_CORRECTION_REQUEST_PREFIX);
    expect(spec.maxOutputTokens).toBe(HIGHLIGHT_CAPTION_CORRECTION_MAX_OUTPUT_TOKENS);
    // The quote prices a call at its smaller bound, so it is never above what the stage can send.
    expect(HIGHLIGHT_CAPTION_CORRECTION_CALL_MAX_OUTPUT_TOKENS).toBeLessThanOrEqual(
      HIGHLIGHT_CAPTION_CORRECTION_MAX_OUTPUT_TOKENS,
    );
  });

  it('is not the translation operation: the two prefixes differ', () => {
    const translation =
      HIGHLIGHT_PLATFORM_OPERATIONS[HighlightPlatformOperation.CAPTION_TRANSLATION];
    expect(spec.requestPrefix).not.toBe(translation.requestPrefix);
    expect(spec.system).not.toBe(translation.system);
  });

  it('accepts hlk:<clip>:<attempt>:<offset> for a clip of the job', async () => {
    const { manager, hasClipQuery } = build(true);
    await expect(
      manager.isPlatform('j1', HighlightPlatformOperation.CAPTION_CORRECTION, 'hlk:clip1:1:120'),
    ).resolves.toBe(true);
    expect(hasClipQuery).toHaveBeenCalledWith('j1', 'clip1');
  });

  it.each([
    ['another prefix', 'hlc:clip1:1:120'],
    ['a pick id', 'hlm:j1:u0:1'],
    ['a missing offset', 'hlk:clip1:1'],
    ['a long attempt', 'hlk:clip1:123:1'],
    ['a non-numeric offset', 'hlk:clip1:1:x'],
  ])('refuses %s', async (_name, requestId) => {
    const { manager } = build(true);
    await expect(
      manager.isPlatform('j1', HighlightPlatformOperation.CAPTION_CORRECTION, requestId),
    ).resolves.toBe(false);
  });

  it('refuses a clip the job does not have', async () => {
    const { manager } = build(false);
    await expect(
      manager.isPlatform('j1', HighlightPlatformOperation.CAPTION_CORRECTION, 'hlk:clip9:1:120'),
    ).resolves.toBe(false);
  });
});
