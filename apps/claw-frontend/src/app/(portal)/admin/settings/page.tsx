import { redirect } from 'next/navigation';

import { ROUTES } from '@/constants';
import { REGISTRY_SETTINGS_DEFAULT_SCOPE } from '@/constants/registry-settings.constants';

export default function AdminSettingsIndexPage(): never {
  redirect(ROUTES.ADMIN_SETTINGS_SCOPE(REGISTRY_SETTINGS_DEFAULT_SCOPE));
}
