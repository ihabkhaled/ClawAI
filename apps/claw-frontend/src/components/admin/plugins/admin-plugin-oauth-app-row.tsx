import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { PluginOAuthAppRowProps } from '@/types/plugin-oauth-apps.types';

/** One registered app: its name, the platforms it serves, and whether a secret is stored. Never the secret. */
export function AdminPluginOAuthAppRow({
  app,
  onEdit,
  onDelete,
  t,
}: PluginOAuthAppRowProps): React.ReactElement {
  return (
    <li className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <p className="font-medium break-words">{app.name}</p>
        <p className="text-muted-foreground text-xs break-all" dir="ltr">
          {app.slugs.length === 0 ? t('pluginConnect.admin.noPlatforms') : app.slugs.join(', ')}
        </p>
        <Badge variant={app.hasSecret ? 'success' : 'secondary'}>
          {app.hasSecret
            ? t('pluginConnect.admin.secretStored')
            : t('pluginConnect.admin.noSecret')}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={t('pluginConnect.admin.editApp', { value: app.name })}
          onClick={() => {
            onEdit(app);
          }}
        >
          {t('pluginConnect.admin.edit')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={t('pluginConnect.admin.deleteApp', { value: app.name })}
          onClick={() => {
            onDelete(app);
          }}
        >
          {t('pluginConnect.admin.delete')}
        </Button>
      </div>
    </li>
  );
}
