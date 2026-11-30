import { AdminHighlightYoutubeSteps } from '@/components/admin/highlights/admin-highlight-youtube-steps';
import { PasswordInput } from '@/components/common/password-input';
import { HighlightCopyButton } from '@/components/highlights/highlight-copy-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  HIGHLIGHT_YOUTUBE_REQUIREMENT_KEYS,
  HIGHLIGHT_YOUTUBE_STATE_KEYS,
} from '@/constants/highlight-youtube-app.constants';
import type { AdminHighlightYoutubeProps } from '@/types/highlight-admin.types';

/**
 * The Google OAuth app used for the optional YouTube upload: configured or not, what is missing,
 * the redirect address to copy into Google, the keys (the secret is write-only) and the switch.
 */
export function AdminHighlightYoutube({
  youtube,
  t,
}: AdminHighlightYoutubeProps): React.ReactElement {
  return (
    <section
      id="youtube-setup"
      aria-labelledby="admin-highlight-youtube"
      className="flex flex-col gap-3"
      data-testid="admin-youtube-setup"
    >
      <h2 id="admin-highlight-youtube" className="text-base font-semibold">
        {t('highlights.admin.youtubeTitle')}
      </h2>
      {youtube.isLoading ? (
        <p className="text-muted-foreground text-sm">{t('highlights.admin.loading')}</p>
      ) : null}
      {youtube.isError ? (
        <p role="alert" className="text-destructive text-sm">
          {t('highlights.admin.error')}
        </p>
      ) : null}
      {youtube.state === null ? null : (
        <div className="flex flex-col gap-2" role="status">
          <Badge
            variant={youtube.isConfigured ? 'default' : 'outline'}
            className="self-start"
            data-testid="admin-youtube-state"
          >
            {t(HIGHLIGHT_YOUTUBE_STATE_KEYS[youtube.state])}
          </Badge>
          {youtube.missing.length === 0 ? null : (
            <ul className="text-muted-foreground list-disc ps-5 text-sm">
              {youtube.missing.map((requirement) => (
                <li key={requirement}>{t(HIGHLIGHT_YOUTUBE_REQUIREMENT_KEYS[requirement])}</li>
              ))}
            </ul>
          )}
          {youtube.view?.uploadsEnabledByPolicy === false ? (
            <p className="text-warning text-sm">
              {t('featureAccess.youtubeSetup.policyUploadsOff')}
            </p>
          ) : null}
        </div>
      )}
      <AdminHighlightYoutubeSteps t={t} />
      {youtube.view === null ? null : (
        <form
          className="flex max-w-xl flex-col gap-3"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            youtube.save();
          }}
        >
          <div className="space-y-1">
            <span className="text-sm font-medium">{t('highlights.admin.redirectUri')}</span>
            <div className="flex flex-wrap items-center gap-2">
              <code dir="ltr" className="bg-muted min-w-0 rounded px-2 py-1 text-xs break-all">
                {youtube.redirectUri}
              </code>
              <HighlightCopyButton
                text={youtube.redirectUri}
                label={t('highlights.admin.copyRedirectUri')}
                copiedLabel={t('highlights.clips.copied')}
              />
            </div>
          </div>
          <div className="space-y-1">
            <label htmlFor="youtube-client-id" className="text-sm font-medium">
              {t('highlights.admin.clientId')}
            </label>
            <Input
              id="youtube-client-id"
              name="youtube-client-id"
              dir="ltr"
              autoComplete="off"
              value={youtube.clientId}
              onChange={(event) => youtube.setClientId(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="youtube-client-secret" className="text-sm font-medium">
              {t('highlights.admin.clientSecret')}
            </label>
            <PasswordInput
              id="youtube-client-secret"
              name="youtube-client-secret"
              dir="ltr"
              autoComplete="new-password"
              value={youtube.clientSecret}
              aria-describedby="youtube-client-secret-hint"
              onChange={(event) => youtube.setClientSecret(event.target.value)}
            />
            <p id="youtube-client-secret-hint" className="text-muted-foreground text-xs">
              {youtube.view.hasClientSecret ? `${t('highlights.admin.secretSaved')} ` : null}
              {t(
                youtube.needsSecret
                  ? 'highlights.admin.secretRequired'
                  : 'highlights.admin.secretKeep',
              )}
            </p>
          </div>
          <label className="touch:min-h-11 flex items-center gap-2 text-sm">
            <Switch checked={youtube.enabled} onCheckedChange={youtube.setEnabled} />
            {t('highlights.admin.appEnabled')}
          </label>
          <Button
            type="submit"
            className="touch:min-h-11 self-start"
            disabled={!youtube.canSave || youtube.isSaving}
            isLoading={youtube.isSaving}
          >
            {t('highlights.admin.save')}
          </Button>
        </form>
      )}
    </section>
  );
}
