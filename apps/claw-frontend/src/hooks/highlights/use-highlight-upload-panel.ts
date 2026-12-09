'use client';

import { useRef, useState } from 'react';

import type {
  UseHighlightUploadPanelResult,
  UseHighlightUploadResult,
} from '@/types/highlight-upload.types';
import {
  canPickHighlightHandle,
  highlightHandleOfDrop,
  pickHighlightFile,
} from '@/utilities/highlight-file-picker.utility';

/** The picker, the drop zone and the stop confirmation of the upload panel. */
export function useHighlightUploadPanel(
  upload: UseHighlightUploadResult,
): UseHighlightUploadPanelResult {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isOver, setIsOver] = useState(false);
  const [isConfirming, setConfirming] = useState(false);
  const pick = (files: FileList | null): void => {
    const chosen = files?.[0];
    if (chosen !== undefined) {
      upload.choose(chosen);
    }
  };
  return {
    inputRef,
    isOver,
    setIsOver,
    // Where the browser gives a file handle, an upload can later continue without picking again.
    openPicker: () => {
      if (!canPickHighlightHandle()) {
        inputRef.current?.click();
        return;
      }
      void pickHighlightFile().then((picked) => {
        if (picked !== null) {
          upload.choose(picked.file, picked.handle);
        }
      });
    },
    pick,
    drop: (data) => {
      const handle = highlightHandleOfDrop(data);
      const file = data.files[0];
      if (handle === null || file === undefined) {
        pick(data.files);
        return;
      }
      void handle.then((found) => upload.choose(file, found));
    },
    isConfirming,
    setConfirming,
    confirmStop: () => {
      setConfirming(false);
      upload.reset();
    },
  };
}
