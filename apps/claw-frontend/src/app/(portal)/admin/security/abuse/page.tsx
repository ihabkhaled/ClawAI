'use client';

import { AlertTriangle } from 'lucide-react';
import type { ReactElement } from 'react';

import { AbuseSettingsGroupCard } from '@/components/admin/abuse/abuse-settings-group-card';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { useAdminAbuseSettingsPage } from '@/hooks/admin/use-admin-abuse-settings-page';

/**
 * Abuse protection (ADR-233): the `security.abuse.*` SystemSetting keys that decide when a
 * signed-in account that hammers, probes or scans is suspended automatically, for how long, and
 * how long the evidence is kept. The kill switch comes first. Gated on ADMIN_SYSTEM_VIEW by
 * ROUTE_PERMISSIONS; editing additionally needs the permission the settings PUT enforces (see the
 * controller hook). No rows yet is not an empty state: every field then shows its default.
 */
export default function AdminSecurityAbusePage(): ReactElement {
  const page = useAdminAbuseSettingsPage();
  let content: ReactElement;
  if (page.isLoading) {
    content = <LoadingSpinner label={page.t('adminSecurity.loading')} />;
  } else if (page.isError) {
    content = (
      <EmptyState
        icon={AlertTriangle}
        title={page.t('adminSecurity.loadFailed')}
        action={
          <Button variant="outline" onClick={page.retry}>
            {page.t('common.retry')}
          </Button>
        }
      />
    );
  } else {
    content = (
      <div className="flex flex-col gap-4">
        {page.canEdit ? null : (
          <p className="text-muted-foreground text-sm" data-testid="abuse-read-only">
            {page.t('adminSecurity.readOnly')}
          </p>
        )}
        {page.groups.map((group) => (
          <AbuseSettingsGroupCard
            key={group.definition.group}
            group={group}
            values={page.values}
            errors={page.errors}
            disabled={!page.canEdit || page.isSaving}
            onChange={page.setValue}
            t={page.t}
          />
        ))}
        <div className="flex justify-end">
          <Button
            onClick={page.save}
            disabled={!page.canEdit || !page.hasChanges}
            isLoading={page.isSaving}
          >
            {page.isSaving ? page.t('adminSecurity.saving') : page.t('adminSecurity.save')}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6">
      <PageHeader
        title={page.t('adminAbuse.title')}
        description={page.t('adminAbuse.description')}
      />
      {content}
    </div>
  );
}
