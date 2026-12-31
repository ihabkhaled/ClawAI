import { create } from 'zustand';

import type { SurfaceLimitNoticeState } from '@/types/surface-limit-notice.types';

/**
 * The plan-limit refusal of the last Compare or lab send. A thread view reads its own send error; these pages
 * send through many hooks, so the shared send handover writes it here and the page shell shows it.
 */
export const useSurfaceLimitNoticeStore = create<SurfaceLimitNoticeState>((set) => ({
  notice: null,
  setNotice: (notice) => set({ notice }),
}));
