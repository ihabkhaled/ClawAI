import { PasswordInput } from '@/components/common/password-input';
import { HighlightCopyButton } from '@/components/highlights/highlight-copy-button';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import type { AdminHighlightYoutubeProps } from '@/types/highlight-admin.types';

/** The Google OAuth app used for the optional upload. The secret is never shown again. */
export function AdminHighlightYoutube({
  youtube,
  t,
}: AdminHighlightYoutubeProps): React.ReactElement {
  return (
    <section aria-labelledby="admin-highlight-youtube" className="flex flex-col gap-3">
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
          <div className="space-y-1">
            <span className="text-sm font-medium">{t('highlights.admin.redirectUri')}</span>
            <div className="flex flex-wrap items-center gap-2">
              <code dir="ltr" className="bg-muted rounded px-2 py-1 text-xs break-all">
                {youtube.redirectUri}
              </code>
              <HighlightCopyButton
                text={youtube.redirectUri}
                label={t('highlights.admin.copyRedirectUri')}
                copiedLabel={t('highlights.clips.copied')}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={youtube.enabled}
              onCheckedChange={(checked) => youtube.setEnabled(checked === true)}
            />
            {t('highlights.admin.appEnabled')}
          </label>
          <Button
            type="submit"
            className="self-start"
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
