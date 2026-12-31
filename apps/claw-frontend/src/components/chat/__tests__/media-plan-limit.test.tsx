import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AudioGenerationCard } from '@/components/chat/audio-generation-card';
import { ImageGenerationBubble } from '@/components/chat/image-generation-bubble';
import { VideoGenerationBubble } from '@/components/chat/video-generation-bubble';
import { VideoProjectError } from '@/components/video-project/video-project-error';
import { MEDIA_TRANSCRIPT_REFUSAL_KEYS } from '@/constants/narration.constants';
import { VideoProjectStatus } from '@/enums/video-project.enum';
import { resolveSpeechErrorCodeKey } from '@/utilities/message-speech.utility';

const PLAN_LIMIT = 'PROVIDER_COST_BUDGET_EXCEEDED';
const PLAN_KEY = 'chat.errors.planUsageLimitReached';

const failed = {
  status: 'FAILED',
  provider: 'P',
  model: 'm',
  errorCode: PLAN_LIMIT,
  errorMessage: 'stored English words',
  asset: null,
};

vi.mock('@/hooks/credit/use-credit-wallet', () => ({
  useCreditWallet: () => ({ wallet: null }),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en', dir: 'ltr' }),
}));
vi.mock('@/hooks/chat/use-audio-generation-state', () => ({
  useAudioGenerationState: () => ({ generation: failed, handleRetry: vi.fn() }),
}));
vi.mock('@/hooks/chat/use-image-generation-bubble-state', () => ({
  useImageGenerationBubbleState: () => ({ generation: failed, handleRetry: vi.fn() }),
}));
vi.mock('@/hooks/chat/use-video-generation-bubble-state', () => ({
  useVideoGenerationBubbleState: () => ({ generation: failed, handleRetry: vi.fn() }),
}));
vi.mock('@/hooks/chat/use-authenticated-video', () => ({
  useAuthenticatedVideo: () => ({ blobUrl: null, failed: false }),
}));
vi.mock('@/hooks/chat/use-authenticated-image', () => ({
  useAuthenticatedImage: () => ({ blobUrl: null, hasFailed: false, reload: vi.fn() }),
}));

describe('a media refusal for the monthly plan limit', () => {
  it.each([
    ['picture', <ImageGenerationBubble key="i" generationId="g" prompt="fox" />],
    ['clip', <VideoGenerationBubble key="v" generationId="g" prompt="fox" />],
    ['voice or music', <AudioGenerationCard key="a" generationId="g" prompt="fox" />],
  ])('says so for a %s and offers no retry', (_name, card) => {
    render(card);
    expect(screen.getByText(PLAN_KEY, { exact: false })).toBeInTheDocument();
    expect(screen.queryByText('stored English words', { exact: false })).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says so for a video of several scenes and offers no retry', () => {
    render(
      <VideoProjectError
        project={{ status: VideoProjectStatus.FAILED, errorCode: 'planLimit' } as never}
        actions={{} as never}
        isBusy={false}
      />,
    );
    expect(screen.getByText('chat.limits.planUsageTitle')).toBeInTheDocument();
    expect(screen.getByText('chat.limits.planUsageBody')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says so for read aloud and for a linked recording', () => {
    expect(resolveSpeechErrorCodeKey(PLAN_LIMIT)).toBe(PLAN_KEY);
    expect(Reflect.get(MEDIA_TRANSCRIPT_REFUSAL_KEYS, PLAN_LIMIT)).toBe(PLAN_KEY);
  });
});
