import { Checkbox } from '@/components/ui/checkbox';
import { LIVE_PLATFORM_NAMES, LIVE_SERVER_PULL_PLATFORMS } from '@/constants/live.constants';
import type { AdminLivePolicyPartProps } from '@/types/live-admin.types';

/** Which platforms ClawAI's server reads itself, one switch each. None = browser capture only. */
export function AdminLiveServerPull({
  values,
  form,
  t,
}: AdminLivePolicyPartProps): React.ReactElement {
  return (
    <fieldset
      className="border-border flex flex-col gap-3 rounded-lg border p-3"
      data-testid="admin-live-server-pull"
    >
      <legend className="text-foreground px-1 text-sm font-semibold">
        {t('live.admin.serverPullTitle')}
      </legend>
      <p className="text-muted-foreground text-xs">{t('live.admin.serverPullHint')}</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {LIVE_SERVER_PULL_PLATFORMS.map((platform) => (
          <label key={platform} className="touch:min-h-11 flex items-center gap-2 text-sm">
            <Checkbox
              checked={values.serverPullPlatforms.includes(platform)}
              onCheckedChange={(checked) =>
                form.toggleServerPullPlatform(platform, checked === true)
              }
            />
            <bdi>{LIVE_PLATFORM_NAMES[platform]}</bdi>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
