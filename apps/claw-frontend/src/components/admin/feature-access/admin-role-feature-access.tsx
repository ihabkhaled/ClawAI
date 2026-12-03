import Link from 'next/link';
import type { ReactElement } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAdminRoleFeatureAccess } from '@/hooks/admin/feature-access/use-admin-role-feature-access';
import type { AdminRoleFeatureAccessProps } from '@/types/admin-feature-access.types';

/** "Access by role", read-only: a role must grant the feature as well as the plan (ADR-242). */
export function AdminRoleFeatureAccess({ feature }: AdminRoleFeatureAccessProps): ReactElement {
  const access = useAdminRoleFeatureAccess(feature);
  const { t } = access;
  return (
    <section
      aria-labelledby={`admin-role-access-${feature}`}
      className="flex flex-col gap-3"
      data-testid="admin-role-access"
    >
      <div className="flex flex-col gap-1">
        <h2 id={`admin-role-access-${feature}`} className="text-base font-semibold">
          {t('featureAccess.admin.byRoleTitle')}
        </h2>
        <p className="text-muted-foreground text-sm">{t('featureAccess.admin.byRoleHelp')}</p>
      </div>
      {access.canReadRoles ? null : (
        <p className="border-border rounded-lg border border-dashed p-3 text-sm" role="status">
          {t('featureAccess.admin.needsRolePermission')}
        </p>
      )}
      {access.isLoading ? (
        <p className="text-muted-foreground text-sm">{t('common.loading')}</p>
      ) : null}
      {access.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-destructive text-sm">{t('featureAccess.admin.loadError')}</p>
          <Button type="button" variant="outline" size="sm" onClick={access.retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {access.rows.map((row) => (
          <li
            key={row.roleId}
            className="border-border flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
          >
            <Link
              href={row.href}
              className="touch:inline-flex touch:min-h-11 touch:items-center min-w-0 text-sm underline"
            >
              <bdi className="break-words">{row.name}</bdi>
            </Link>
            <Badge variant={row.isAllowed ? 'default' : 'outline'}>
              {row.isAdministrator
                ? t('featureAccess.admin.alwaysAllowed')
                : t(
                    row.isAllowed
                      ? 'featureAccess.admin.roleAllowed'
                      : 'featureAccess.admin.roleDenied',
                  )}
            </Badge>
          </li>
        ))}
      </ul>
    </section>
  );
}
