import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ImageGenerationBubble } from '@/components/chat/image-generation-bubble';
import { ImageGenerationStatus } from '@/enums';

vi.mock('@/hooks/chat/use-image-generation-bubble-state', () => ({
  useImageGenerationBubbleState: () => ({
    generation: {
      status: ImageGenerationStatus.COMPLETED,
      assets: [{ url: '/api/v1/images/gone' }],
    },
  }),
}));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('a finished image whose picture cannot be loaded', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says so and offers to load it again, instead of loading forever', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<ImageGenerationBubble generationId="g1" prompt="a cat" />);
    await waitFor(() => expect(screen.getByText('chat.attachment.unavailable')).toBeDefined());
    expect(screen.queryByText('chat.loadingImage')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});
