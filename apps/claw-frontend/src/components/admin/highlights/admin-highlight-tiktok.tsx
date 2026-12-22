import { AdminHighlightTiktokSteps } from '@/components/admin/highlights/admin-highlight-tiktok-steps';
import { PasswordInput } from '@/components/common/password-input';
import { HighlightCopyButton } from '@/components/highlights/highlight-copy-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  HIGHLIGHT_TIKTOK_REQUIREMENT_KEYS,
  HIGHLIGHT_TIKTOK_STATE_KEYS,
} from '@/constants/highlight-tiktok-app.constants';
import type { AdminHighlightTiktokProps } from '@/types/highlight-admin.types';
import { formatHighlightDate } from '@/utilities/highlight-format.utility';

/**
 * The TikTok app used for the optional posting: configured or not, what is missing, the two
 * addresses TikTok must know, the keys (the secret is write-only) and the two switches.
 */
export function AdminHighlightTiktok({
  tiktok,
  t,
  locale,
}: AdminHighlightTiktokProps): React.ReactElement {
  return (
    <section
      id="tiktok-setup"
      aria-labelledby="admin-highlight-tiktok"
      className="flex flex-col gap-3"
      data-testid="admin-tiktok-setup"
    >
      <h2 id="admin-highlight-tiktok" className="text-base font-semibold">
        {t('highlights.admin.tiktokTitle')}
      </h2>
      {tiktok.isLoading ? (
        <p className="text-muted-foreground text-sm">{t('highlights.admin.loading')}</p>
      ) : null}
      {tiktok.isError ? (
        <p role="alert" className="text-destructive text-sm">
          {t('highlights.admin.error')}
        </p>
      ) : null}
      {tiktok.state === null ? null : (
        <div className="flex flex-col gap-2" role="status">
          <Badge
            variant={tiktok.isConfigured ? 'default' : 'outline'}
            className="self-start"
            data-testid="admin-tiktok-state"
          >
            {t(HIGHLIGHT_TIKTOK_STATE_KEYS[tiktok.state])}
          </Badge>
          {tiktok.missing.length === 0 ? null : (
            <ul className="text-muted-foreground list-disc ps-5 text-sm">
              {tiktok.missing.map((requirement) => (
                <li key={requirement}>{t(HIGHLIGHT_TIKTOK_REQUIREMENT_KEYS[requirement])}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <AdminHighlightTiktokSteps t={t} />
      {tiktok.view === null ? null : (
        <form
          className="flex max-w-xl flex-col gap-3"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            tiktok.save();
          }}
        >
          <div className="space-y-1">
            <span className="text-sm font-medium">{t('highlights.admin.redirectUri')}</span>
            <div className="flex flex-wrap items-center gap-2">
              <code dir="ltr" className="bg-muted min-w-0 rounded px-2 py-1 text-xs break-all">
                {tiktok.redirectUri}
              </code>
              <HighlightCopyButton
                text={tiktok.redirectUri}
                label={t('highlights.admin.copyRedirectUri')}
                copiedLabel={t('highlights.clips.copied')}
              />
            </div>
          </div>
          <div className="space-y-1">
            <span className="text-sm font-medium">{t('highlights.admin.tiktokPullUrlPrefix')}</span>
            <div className="flex flex-wrap items-center gap-2">
              <code dir="ltr" className="bg-muted min-w-0 rounded px-2 py-1 text-xs break-all">
                {tiktok.view.pullUrlPrefix}
              </code>
              <HighlightCopyButton
                text={tiktok.view.pullUrlPrefix}
                label={t('highlights.admin.tiktokCopyPullUrl')}
                copiedLabel={t('highlights.clips.copied')}
              />
            </div>
          </div>
          <div className="space-y-1">
            <label htmlFor="tiktok-client-key" className="text-sm font-medium">
              {t('highlights.admin.tiktokClientKey')}
            </label>
            <Input
              id="tiktok-client-key"
              name="tiktok-client-key"
              dir="ltr"
              autoComplete="off"
              value={tiktok.clientKey}
              onChange={(event) => tiktok.setClientKey(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="tiktok-client-secret" className="text-sm font-medium">
              {t('highlights.admin.clientSecret')}
            </label>
            <PasswordInput
              id="tiktok-client-secret"
              name="tiktok-client-secret"
              dir="ltr"
              autoComplete="new-password"
              value={tiktok.clientSecret}
              aria-describedby="tiktok-client-secret-hint"
              onChange={(event) => tiktok.setClientSecret(event.target.value)}
            />
            <p id="tiktok-client-secret-hint" className="text-muted-foreground text-xs">
              {tiktok.view.hasClientSecret ? `${t('highlights.admin.secretSaved')} ` : null}
              {t(
                tiktok.needsSecret
                  ? 'highlights.admin.tiktokSecretRequired'
                  : 'highlights.admin.secretKeep',
              )}
            </p>
          </div>
          <label className="touch:min-h-11 flex items-center gap-2 text-sm">
            <Switch checked={tiktok.enabled} onCheckedChange={tiktok.setEnabled} />
            {t('highlights.admin.appEnabled')}
          </label>
          <div className="space-y-1">
            <label className="touch:min-h-11 flex items-center gap-2 text-sm">
              <Switch
                checked={tiktok.audited}
                onCheckedChange={tiktok.setAudited}
                aria-describedby="tiktok-audited-hint"
              />
              {t('highlights.admin.tiktokAudited')}
            </label>
            <p id="tiktok-audited-hint" className="text-warning text-xs">
              {t('highlights.admin.tiktokAuditedHint')}
            </p>
          </div>
          {tiktok.view.updatedAt === null ? null : (
            <p className="text-muted-foreground text-xs">
              {t('highlights.admin.tiktokUpdatedAt', {
                time: formatHighlightDate(tiktok.view.updatedAt, locale),
              })}
            </p>
          )}
          <Button
            type="submit"
            className="touch:min-h-11 self-start"
            disabled={!tiktok.canSave || tiktok.isSaving}
            isLoading={tiktok.isSaving}
          >
            {t('highlights.admin.save')}
          </Button>
        </form>
      )}
    </section>
  );
}
