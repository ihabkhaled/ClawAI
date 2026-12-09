import { create } from 'zustand';

import { HIGHLIGHT_UPLOAD_INITIAL_STATE } from '@/constants/highlight-upload-state.constants';
import type { HighlightUploadStore } from '@/types/highlight-upload.types';

/**
 * What every screen reads about the video upload in progress. State only: the File, the abort signal
 * and the sending itself live in `services/highlights/highlight-upload-manager`, so an upload does
 * not stop when a page unmounts.
 */
export const useHighlightUploadStore = create<HighlightUploadStore>()((set) => ({
  ...HIGHLIGHT_UPLOAD_INITIAL_STATE,
  patch: (change) => set(change),
  clear: () => set(HIGHLIGHT_UPLOAD_INITIAL_STATE),
}));
