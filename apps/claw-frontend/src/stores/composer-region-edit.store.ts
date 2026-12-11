import { create } from 'zustand';

import type { ComposerRegionEditStore } from '@/types/image-mask-editor.types';

/**
 * How a generated image's card reaches the composer's mask editor.
 *
 * The mask belongs to the next send, and only the composer owns that send. So
 * the composer registers "open the editor for this file" while it is mounted,
 * and a card offers "Edit a region" only when someone has. A surface with no
 * composer that can send a mask (Compare) shows no button.
 */
export const useComposerRegionEditStore = create<ComposerRegionEditStore>()((set) => ({
  open: null,
  register: (open) => {
    set({ open });
  },
  unregister: (open) => {
    set((state) => (state.open === open ? { open: null } : state));
  },
}));
