import { AdminPluginsTab } from '@/enums/admin-plugins-tab.enum';

/** The tab a value names; anything else is the first tab. */
export function parseAdminPluginsTab(value: string | null): AdminPluginsTab {
  return Object.values(AdminPluginsTab).find((tab) => tab === value) ?? AdminPluginsTab.Catalog;
}
