import type { HomeLabelKey } from '@/enums/home-label-key.enum';

/** Where "home" is for the signed-in account, and the words a button to it must carry. */
export type HomeDestination = {
  href: string;
  labelKey: HomeLabelKey;
};
