import Link from 'next/link';

import { REGISTRY_SETTINGS_API_BASES } from '@/constants/registry-settings.constants';
import { ROUTES } from '@/constants/routes.constants';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { RegistrySettingsScopeNavProps } from '@/types/deep-research-hub.types';
import { registryScopeLabel } from '@/utilities/registry-settings-text.utility';

/**
 * One link per service that serves settings, so every scope can be opened from Admin, Settings (the research scope
 * had no link before). The page itself is gated by ADMIN_SYSTEM_VIEW, which every scope shares.
 */
export function RegistrySettingsScopeNav({
  scope,
  t,
}: RegistrySettingsScopeNavProps): React.ReactElement {
  const { locale } = useTranslation();
  return (
    <nav aria-label={t('deepResearchHub.scopes.label')} data-testid="registry-scope-nav">
      <ul className="flex flex-wrap gap-2">
        {Object.keys(REGISTRY_SETTINGS_API_BASES).map((name) => (
          <li key={name}>
            <Link
              href={ROUTES.ADMIN_SETTINGS_SCOPE(name)}
              aria-current={name === scope ? 'page' : undefined}
              data-testid={`registry-scope-${name}`}
              className={cn(
                'touch:min-h-11 inline-flex min-h-9 items-center rounded-full border px-3 text-sm',
                name === scope
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'text-muted-foreground hover:bg-accent',
              )}
            >
              {registryScopeLabel(name, locale)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
