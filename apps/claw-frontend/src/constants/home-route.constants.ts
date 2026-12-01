import { ROUTES } from '@/constants/routes.constants';
import { HomeLabelKey } from '@/enums/home-label-key.enum';
import type { HomeDestination } from '@/types/home-route.types';

export const DASHBOARD_HOME: HomeDestination = {
  href: ROUTES.DASHBOARD,
  labelKey: HomeLabelKey.BackToDashboard,
};

/** Chat has no route requirement, so it can never refuse the person sent there. */
export const CHAT_HOME: HomeDestination = {
  href: ROUTES.CHAT,
  labelKey: HomeLabelKey.BackToChat,
};
