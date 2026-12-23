import { useSearchParams } from 'next/navigation';
import { useState } from 'react';

import type { AdminPluginsTab } from '@/enums/admin-plugins-tab.enum';
import { useTranslation } from '@/lib/i18n';
import type { UseAdminPluginsPageReturn } from '@/types/plugin-installs.types';
import { parseAdminPluginsTab } from '@/utilities/plugin-admin-tab.utility';

import { useAdminPluginCatalog } from './use-admin-plugin-catalog';
import { useAdminPluginSettings } from './use-admin-plugin-settings';

/** The admin console: the active tab, and the two tabs' state. The route is gated on PLUGINS_ADMIN. */
export function useAdminPluginsPage(): UseAdminPluginsPageReturn {
  const { t } = useTranslation();
  const params = useSearchParams();
  // `?tab=oauth-apps` opens the platform apps tab, the link a platform card gives an admin.
  const [tab, setTab] = useState<AdminPluginsTab>(() => parseAdminPluginsTab(params.get('tab')));
  return { t, tab, setTab, catalog: useAdminPluginCatalog(), settings: useAdminPluginSettings() };
}
