'use client';

import { Button } from '@/components/ui/button';
import { useAdminOAuthAppsTab } from '@/hooks/plugins/use-admin-oauth-apps-tab';

import { AdminPluginCallbackAddress } from './admin-plugin-callback-address';
import { AdminPluginOAuthAppDialog } from './admin-plugin-oauth-app-dialog';
import { AdminPluginOAuthAppRow } from './admin-plugin-oauth-app-row';
import { AdminPluginPlatformSetupList } from './admin-plugin-platform-setup-list';
import { AdminPluginPublishReady } from './admin-plugin-publish-ready';

/**
 * Platform apps (PLUGINS_ADMIN): the client id and write-only secret for each provider, the one
 * address to register, which platforms still need an app, and "check and publish ready platforms".
 */
export function AdminPluginOAuthAppsTab(): React.ReactElement {
  const tab = useAdminOAuthAppsTab();
  const { t } = tab;
  return (
    <div className="flex flex-col gap-6">
      <AdminPluginCallbackAddress t={t} />

      <section aria-labelledby="oauth-apps-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="oauth-apps-heading" className="text-base font-semibold">
            {t('pluginConnect.admin.appsTitle')}
          </h2>
          <Button type="button" size="sm" onClick={tab.startCreate}>
            {t('pluginConnect.admin.addApp')}
          </Button>
        </div>
        {tab.isLoading ? <p role="status">{t('common.loading')}</p> : null}
        {tab.isError ? (
          <div className="flex items-center gap-3">
            <p role="alert" className="text-destructive text-sm">
              {t('pluginConnect.admin.loadFailed')}
            </p>
            <Button type="button" size="sm" variant="outline" onClick={tab.retry}>
              {t('common.retry')}
            </Button>
          </div>
        ) : null}
        {!tab.isLoading && !tab.isError && tab.apps.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('pluginConnect.admin.noApps')}</p>
        ) : null}
        {tab.apps.length > 0 ? (
          <ul className="divide-border border-border divide-y rounded-lg border">
            {tab.apps.map((app) => (
              <AdminPluginOAuthAppRow
                key={app.name}
                app={app}
                onEdit={tab.startEdit}
                onDelete={tab.askDelete}
                t={t}
              />
            ))}
          </ul>
        ) : null}
        {tab.deleting === null ? null : (
          <div
            role="group"
            aria-label={t('pluginConnect.admin.deleteTitle')}
            className="flex flex-col gap-2 rounded-lg border p-3"
          >
            <p className="text-sm">
              {t('pluginConnect.admin.deleteBody', { value: tab.deleting.name })}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={tab.isDeleting}
                onClick={tab.confirmDelete}
              >
                {t('pluginConnect.admin.deleteYes')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={tab.isDeleting}
                onClick={tab.cancelDelete}
              >
                {t('pluginConnect.connections.cancel')}
              </Button>
            </div>
            {tab.deleteFailed ? (
              <p role="alert" className="text-destructive text-xs">
                {t('pluginConnect.admin.errors.generic')}
              </p>
            ) : null}
          </div>
        )}
      </section>

      <section aria-labelledby="oauth-platforms-heading" className="space-y-3">
        <h2 id="oauth-platforms-heading" className="text-base font-semibold">
          {t('pluginConnect.admin.platformsTitle')}
        </h2>
        <AdminPluginPlatformSetupList platforms={tab.platforms} t={t} />
        <AdminPluginPublishReady
          drafts={tab.drafts}
          selected={tab.selected}
          onToggle={tab.togglePicked}
          isPublishing={tab.isPublishing}
          failed={tab.publishFailed}
          result={tab.publishResult}
          onPublish={tab.publish}
          t={t}
        />
      </section>

      <AdminPluginOAuthAppDialog
        open={tab.dialogOpen}
        initial={tab.editing}
        isSaving={tab.isSaving}
        errorKey={tab.saveErrorKey}
        onSave={tab.save}
        onClose={tab.closeDialog}
        t={t}
      />
    </div>
  );
}
