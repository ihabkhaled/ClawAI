import { HIGHLIGHT_UPLOAD_PICKER_ACCEPT } from '@/constants/highlight-upload.constants';
import type {
  HighlightDropItem,
  HighlightFileHandle,
  HighlightFilePickerWindow,
  HighlightPickedFile,
} from '@/types/highlight-upload.types';

function pickerWindow(): HighlightFilePickerWindow {
  return window as unknown as HighlightFilePickerWindow;
}

/** True where picking can also give a handle that survives a restart (Chromium). */
export function canPickHighlightHandle(): boolean {
  return typeof window !== 'undefined' && typeof pickerWindow().showOpenFilePicker === 'function';
}

/** The browser's own picker; null when the user closed it. */
export async function pickHighlightFile(): Promise<HighlightPickedFile | null> {
  try {
    const handles = await pickerWindow().showOpenFilePicker?.({
      types: [{ accept: { ...HIGHLIGHT_UPLOAD_PICKER_ACCEPT } }],
      multiple: false,
    });
    const handle = handles?.[0];
    return handle === undefined ? null : { file: await handle.getFile(), handle };
  } catch {
    return null;
  }
}

/**
 * The handle of a dropped file, where the browser gives one; null where it cannot. Must be called
 * inside the drop event: the items are empty once it returns.
 */
export function highlightHandleOfDrop(
  data: DataTransfer,
): Promise<HighlightFileHandle | null> | null {
  const item = (data.items?.[0] ?? null) as unknown as HighlightDropItem | null;
  if (item?.kind !== 'file' || item.getAsFileSystemHandle === undefined) {
    return null;
  }
  return item
    .getAsFileSystemHandle()
    .then((handle) => (handle?.kind === 'file' ? handle : null))
    .catch(() => null);
}
