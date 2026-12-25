import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import type { PluginPublishReadyPanelProps } from '@/types/plugin-oauth-apps.types';

/** "Check and publish" over the platforms the administrator picks, and the plain result under it. */
export function AdminPluginPublishReady({
  drafts,
  selected,
  onToggle,
  isPublishing,
  failed,
  result,
  onPublish,
  t,
}: PluginPublishReadyPanelProps): React.ReactElement {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-muted-foreground text-xs">{t('pluginConnect.admin.publishHelp')}</p>
      {drafts.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t('pluginConnect.admin.noDrafts')}</p>
      ) : (
        <ul
          aria-label={t('pluginConnect.admin.publishPickLabel')}
          className="border-border grid max-h-72 grid-cols-1 gap-x-3 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          {drafts.map((draft) => (
            <li key={draft.slug} className="min-w-0">
              <label className="flex items-center gap-2 py-1 text-sm">
                <Checkbox
                  aria-label={draft.name}
                  checked={selected.includes(draft.slug)}
                  disabled={isPublishing}
                  onCheckedChange={(next) => {
                    onToggle(draft.slug, next === true);
                  }}
                />
                <span className="min-w-0 truncate">{draft.name}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          size="sm"
          disabled={isPublishing || selected.length === 0}
          onClick={onPublish}
        >
          {isPublishing
            ? t('pluginConnect.admin.publishing')
            : t('pluginConnect.admin.publishReady')}
        </Button>
        <p className="text-muted-foreground text-xs">
          {t('pluginConnect.admin.pickedCount', { count: selected.length })}
        </p>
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
