import { Button } from '@/components/ui/button';
import type { PluginPublishReadyPanelProps } from '@/types/plugin-oauth-apps.types';

/** "Check and publish ready platforms": one bounded action, and the plain result under it. */
export function AdminPluginPublishReady({
  isPublishing,
  failed,
  result,
  onPublish,
  t,
}: PluginPublishReadyPanelProps): React.ReactElement {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="sm" disabled={isPublishing} onClick={onPublish}>
          {isPublishing
            ? t('pluginConnect.admin.publishing')
            : t('pluginConnect.admin.publishReady')}
        </Button>
        <p className="text-muted-foreground text-xs">{t('pluginConnect.admin.publishHelp')}</p>
      </div>
      <div role="status" aria-live="polite" className="text-sm">
        {result === null ? null : (
          <p>
            {t('pluginConnect.admin.publishResult', {
              checked: result.checked,
              published: result.published + result.signInOnly,
              notReady: result.notReady + result.failed,
            })}
          </p>
        )}
        {result !== null && result.remaining > 0 ? (
          <p>{t('pluginConnect.admin.publishRemaining', { remaining: result.remaining })}</p>
        ) : null}
        {failed ? (
          <p role="alert" className="text-destructive">
            {t('pluginConnect.admin.publishFailed')}
          </p>
        ) : null}
      </div>
    </div>
  );
}
