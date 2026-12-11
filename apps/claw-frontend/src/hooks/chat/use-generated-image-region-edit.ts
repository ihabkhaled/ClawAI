import { ImageGenerationStatus } from '@/enums';
import { useComposerRegionEditStore } from '@/stores/composer-region-edit.store';
import type { ImageGeneration } from '@/types/image-generation.types';
import { fileIdFromDownloadPath } from '@/utilities/file-download-path.utility';

/**
 * "Edit a region" for one finished image: opens the composer's mask editor on
 * the generated file. Applying the mask attaches that file to the composer, so
 * the next message edits it. Undefined while there is nothing to edit or no
 * composer to send it from.
 */
export function useGeneratedImageRegionEdit(
  generation: ImageGeneration | null,
): (() => void) | undefined {
  const open = useComposerRegionEditStore((state) => state.open);
  const fileId =
    generation?.status === ImageGenerationStatus.COMPLETED
      ? fileIdFromDownloadPath(generation.assets?.[0]?.url)
      : null;

  if (open === null || fileId === null) {
    return undefined;
  }
  return () => open(fileId);
}
