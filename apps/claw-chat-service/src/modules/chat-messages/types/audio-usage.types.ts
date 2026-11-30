import type { TokenUsage } from '@claw/shared-types';

/** The audio token counts of one reply. */
export type AudioUsage = Pick<TokenUsage, 'audioPromptTokens' | 'cachedAudioPromptTokens'>;
