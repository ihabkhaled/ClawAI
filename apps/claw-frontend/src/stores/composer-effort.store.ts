import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { COMPOSER_EFFORT_STORAGE_KEY } from '@/constants/composer-effort.constants';
import type { ComposerEffortStore } from '@/types/composer-effort.types';

/** The picked effort, one for every composer and kept in this browser. Null until the user picks. */
export const useComposerEffortStore = create<ComposerEffortStore>()(
  persist(
    (set) => ({
      effort: null,
      setEffort: (effort) => set({ effort }),
    }),
    { name: COMPOSER_EFFORT_STORAGE_KEY },
  ),
);
