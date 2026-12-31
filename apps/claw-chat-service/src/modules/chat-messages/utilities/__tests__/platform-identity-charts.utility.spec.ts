import { ChatSurface } from '../../../../common/enums/chat-surface.enum';
import { PLATFORM_CHART_LINE } from '../../constants/platform-identity.constants';
import { buildPlatformIdentityBlock } from '../platform-identity.utility';

describe('buildPlatformIdentityBlock charts line', () => {
  it.each([undefined, ChatSurface.CHAT, ChatSurface.AGENT])(
    'switch off leaves the block of surface %s exactly as it was',
    (surface) => {
      const block = buildPlatformIdentityBlock('https://claw-ai.co', surface);
      expect(buildPlatformIdentityBlock('https://claw-ai.co', surface, false)).toBe(block);
      expect(block).not.toContain('```chart');
    },
  );

  it.each([undefined, ChatSurface.CHAT, ChatSurface.AGENT])(
    'switch on appends one line on surface %s',
    (surface) => {
      expect(buildPlatformIdentityBlock(undefined, surface, true)).toBe(
        `${buildPlatformIdentityBlock(undefined, surface)}\n${PLATFORM_CHART_LINE}`,
      );
    },
  );
});
