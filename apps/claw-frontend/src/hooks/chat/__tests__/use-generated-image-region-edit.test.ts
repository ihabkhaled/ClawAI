import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';

import { ImageGenerationStatus } from '@/enums';
import { useComposerMaskEdit } from '@/hooks/chat/use-composer-mask-edit';
import { useGeneratedImageRegionEdit } from '@/hooks/chat/use-generated-image-region-edit';
import { useRegisterComposerRegionEdit } from '@/hooks/chat/use-register-composer-region-edit';
import { useComposerRegionEditStore } from '@/stores/composer-region-edit.store';
import type { ImageGeneration } from '@/types/image-generation.types';

const generated = (
  status: ImageGenerationStatus = ImageGenerationStatus.COMPLETED,
  url = '/api/v1/files/download/file-out',
): ImageGeneration => ({
  id: 'img-1',
  status,
  provider: 'IMAGE_OPENAI',
  model: 'gpt-image-1',
  prompt: 'a lighthouse',
  assets: [
    {
      id: 'asset-1',
      url,
      downloadUrl: url,
      mimeType: 'image/png',
      width: null,
      height: null,
      sizeBytes: null,
    },
  ],
  createdAt: '2026-12-11T00:00:00Z',
  updatedAt: '2026-12-11T00:00:00Z',
});

/** The composer's half: its attached files, its mask state, registered for cards. */
function useComposer() {
  const [selectedFileIds, setSelectedFileIds] = useState<string[]>(['other-file']);
  const maskEdit = useComposerMaskEdit({
    selectedFileIds,
    onSelectedFileIdsChange: setSelectedFileIds,
  });
  useRegisterComposerRegionEdit(maskEdit.openEditor);
  return { selectedFileIds, maskEdit };
}

describe('useGeneratedImageRegionEdit', () => {
  beforeEach(() => {
    useComposerRegionEditStore.setState({ open: null });
  });

  it('opens the composer mask editor on the generated file, then sends it masked', () => {
    const composer = renderHook(() => useComposer());
    const card = renderHook(() => useGeneratedImageRegionEdit(generated()));

    act(() => card.result.current?.());
    expect(composer.result.current.maskEdit.editingFileId).toBe('file-out');

    act(() => composer.result.current.maskEdit.applyMask('file-out', 'mask-1'));
    expect(composer.result.current.selectedFileIds).toEqual(['file-out', 'other-file']);
    let sentMask: string | undefined;
    act(() => {
      sentMask = composer.result.current.maskEdit.consumeMaskFor(
        composer.result.current.selectedFileIds,
      );
    });
    expect(sentMask).toBe('mask-1');
  });

  it('offers nothing when no composer is mounted, and again nothing after it unmounts', () => {
    const card = renderHook(() => useGeneratedImageRegionEdit(generated()));
    expect(card.result.current).toBeUndefined();

    const composer = renderHook(() => useComposer());
    expect(card.result.current).toBeDefined();

    composer.unmount();
    card.rerender();
    expect(card.result.current).toBeUndefined();
  });

  it.each([
    ['no generation yet', null],
    ['an image still generating', generated(ImageGenerationStatus.GENERATING)],
    [
      'an asset that is not a stored file',
      generated(ImageGenerationStatus.COMPLETED, 'https://x/y'),
    ],
    ['a finished row with no asset', { ...generated(), assets: [] }],
  ])('offers nothing for %s', (_label, generation) => {
    renderHook(() => useComposer());

    const card = renderHook(() => useGeneratedImageRegionEdit(generation));

    expect(card.result.current).toBeUndefined();
  });
});
