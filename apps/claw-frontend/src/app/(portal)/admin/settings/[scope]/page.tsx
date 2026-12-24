'use client';

import { AlertTriangle, SearchX } from 'lucide-react';
import type { ReactElement } from 'react';

import { RegistrySettingEditDialog } from '@/components/admin/registry-settings/registry-setting-edit-dialog';
import { RegistrySettingHistorySheet } from '@/components/admin/registry-settings/registry-setting-history-sheet';
import { RegistrySettingResetDialog } from '@/components/admin/registry-settings/registry-setting-reset-dialog';
import { RegistrySettingsGroupCard } from '@/components/admin/registry-settings/registry-settings-group-card';
import { RegistrySettingsScopeNav } from '@/components/admin/registry-settings/registry-settings-scope-nav';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { useRegistrySettingsPage } from '@/hooks/admin/use-registry-settings-page';

/**
 * `/admin/settings/[scope]` (ADR-295): every registry setting one service serves, with its bounds, default and
 * history, edited one key at a time. Definitions come from the server, so a new setting appears with no
 * change here. Gated on ADMIN_SYSTEM_VIEW by ROUTE_PERMISSIONS; the write controls need ADMIN_SETTINGS_MANAGE.
 */
export default function AdminRegistrySettingsPage(): ReactElement {
  const page = useRegistrySettingsPage();
  const { t } = page;
  let content: ReactElement;
  if (!page.isScopeValid) {
    content = <EmptyState icon={SearchX} title={t('registrySettings.unknownScope')} />;
  } else if (page.isLoading) {
    content = <LoadingSpinner label={t('registrySettings.loading')} />;
  } else if (page.isError) {
    content = (
      <EmptyState
        icon={AlertTriangle}
        title={t('registrySettings.loadFailed')}
        action={
          <Button variant="outline" onClick={page.retry}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  } else if (page.groups.length === 0) {
    content = <EmptyState icon={SearchX} title={t('registrySettings.empty')} />;
  } else {
    content = (
      <div className="flex flex-col gap-4">
        {page.canManage ? null : (
          <p className="text-muted-foreground text-sm" data-testid="registry-read-only">
            {t('registrySettings.readOnly')}
          </p>
        )}
        {page.groups.map((group) => (
          <RegistrySettingsGroupCard
            key={group.name}
            group={group}
            canManage={page.canManage}
            t={t}
            onEdit={page.openEdit}
            onReset={page.openReset}
            onHistory={page.openHistory}
          />
        ))}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6">
      <PageHeader
        title={t('registrySettings.title', { scope: page.scopeLabel })}
        description={t('registrySettings.description')}
      />
      <RegistrySettingsScopeNav scope={page.scope} t={t} />
      {content}
      {page.editing === null ? null : (
        <RegistrySettingEditDialog
          scope={page.scope}
          setting={page.editing}
          onClose={page.closeDialogs}
        />
      )}
      {page.resetting === null ? null : (
        <RegistrySettingResetDialog
          scope={page.scope}
          setting={page.resetting}
          onClose={page.closeDialogs}
        />
      )}
      {page.history === null ? null : (
        <RegistrySettingHistorySheet
          scope={page.scope}
          setting={page.history}
          onClose={page.closeDialogs}
        />
      )}
    </div>
  );
}
