import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useComposerAttachmentTile } from '@/hooks/chat/use-composer-attachment-tile';

let mockSizeBytes = 0;
vi.mock('@/hooks/files/use-attachment-file-meta', () => ({
  useAttachmentFileMeta: () => ({
    file: { id: 'f', filename: 'photo.png', mimeType: 'image/png', sizeBytes: mockSizeBytes },
    isLoading: false,
    isError: false,
  }),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en', dir: 'ltr' }),
}));

describe('useComposerAttachmentTile image size', () => {
  it('draws a small picture as a thumbnail', () => {
    mockSizeBytes = 200 * 1024;
    const { result } = renderHook(() => useComposerAttachmentTile('f'));
    expect([result.current.showImage, result.current.showDocument]).toEqual([true, false]);
  });

  // Attaching a saved file must not download it again just to draw a 56 px tile.
  it('shows a large picture as its name and size, downloading nothing', () => {
    mockSizeBytes = 30 * 1024 * 1024;
    const { result } = renderHook(() => useComposerAttachmentTile('f'));
    expect([result.current.showImage, result.current.showDocument]).toEqual([false, true]);
  });
});
