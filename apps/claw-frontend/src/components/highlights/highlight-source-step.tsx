import { HighlightOwnVideoPicker } from '@/components/highlights/highlight-own-video-picker';
import { HighlightPlanLimits } from '@/components/highlights/highlight-plan-limits';
import { HighlightUploadPanel } from '@/components/highlights/highlight-upload-panel';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { HIGHLIGHT_UPLOAD_PLATFORM } from '@/constants/highlight-upload.constants';
import { HIGHLIGHT_URL_LIMIT_CHARS } from '@/constants/highlight.constants';
import { HighlightSourceTab } from '@/enums/highlight.enum';
import type { HighlightWizardStepProps } from '@/types/highlight-component.types';
import { formatHighlightTime } from '@/utilities/highlight-format.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/**
 * Step 1: a link to check, or a video file to upload (ADR-254). The preview holds only for the
 * checked address or the checked file.
 */
export function HighlightSourceStep({ wizard }: HighlightWizardStepProps): React.ReactElement {
  const { t, source, form } = wizard;
  const { probe } = source;
  const limits = wizard.config.config?.limits;
  // A user with a connected channel may pick one of their own uploads instead of pasting a link
  // (the wizard's channel list holds only channels that can work, ADR-260).
  const [ownChannel] = wizard.youtube.accounts;
  const linkForm = (
    <div className="flex flex-col gap-3">
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          source.check();
        }}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <label htmlFor="highlight-url" className="text-sm font-medium">
            {t('highlights.wizard.urlLabel')}
          </label>
          <Input
            id="highlight-url"
            name="highlight-url"
            type="url"
            inputMode="url"
            dir="ltr"
            maxLength={HIGHLIGHT_URL_LIMIT_CHARS}
            value={form.url}
            placeholder={t('highlights.wizard.urlPlaceholder')}
            aria-describedby={source.error === null ? undefined : 'highlight-url-error'}
            error={source.error !== null}
            onChange={(event) => source.setUrl(event.target.value)}
          />
        </div>
        <Button
          type="submit"
          disabled={!source.canCheck || source.isChecking}
          isLoading={source.isChecking}
        >
          {t('highlights.wizard.check')}
        </Button>
      </form>
      {ownChannel === undefined ? null : (
        <HighlightOwnVideoPicker accountId={ownChannel.id} onPickUrl={source.pickVideo} t={t} />
      )}
      {source.error === null ? null : (
        <p id="highlight-url-error" role="alert" className="text-destructive text-sm">
          {source.error}
        </p>
      )}
      {source.canUploadInstead ? (
        <div className="flex flex-col items-start gap-2" data-testid="highlight-upload-instead">
          <p className="text-muted-foreground text-sm">{t('highlights.upload.insteadHint')}</p>
          <Button type="button" variant="outline" onClick={source.uploadInstead}>
            {t('highlights.upload.instead')}
          </Button>
        </div>
      ) : null}
    </div>
  );
  return (
    <div className="flex flex-col gap-4">
      {source.fileSourceAvailable ? (
        <Tabs
          value={source.tab}
          onValueChange={(value) =>
            source.setTab(
              value === HighlightSourceTab.FILE ? HighlightSourceTab.FILE : HighlightSourceTab.LINK,
            )
          }
        >
          <TabsList aria-label={t('highlights.upload.tabsLabel')}>
            <TabsTrigger value={HighlightSourceTab.LINK}>
              {t('highlights.upload.tabLink')}
            </TabsTrigger>
            <TabsTrigger value={HighlightSourceTab.FILE}>
              {t('highlights.upload.tabFile')}
            </TabsTrigger>
          </TabsList>
          <TabsContent value={HighlightSourceTab.LINK}>{linkForm}</TabsContent>
          <TabsContent value={HighlightSourceTab.FILE}>
            <HighlightUploadPanel
              upload={source.upload}
              t={t}
              maxSeconds={source.upload.maxSourceSeconds}
              maxBytes={source.upload.maxUploadBytes}
            />
          </TabsContent>
        </Tabs>
      ) : (
        linkForm
      )}
      <HighlightPlanLimits limits={limits} />
      {probe === null ? null : (
        <div
          className="border-border bg-card space-y-2 rounded-lg border p-4"
          data-testid="highlight-source-preview"
        >
          <p role="status" className="text-success text-sm font-medium">
            {t('highlights.wizard.sourceReady')}
          </p>
          {probe.title === null ? null : (
            <p
              dir={resolveTextDirection(probe.title)}
              className="text-start text-sm font-semibold break-words"
            >
              {probe.title}
            </p>
          )}
          <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground text-xs">
                {t('highlights.wizard.sourcePlatform')}
              </dt>
              <dd>
                <bdi>
                  {probe.platform === HIGHLIGHT_UPLOAD_PLATFORM
                    ? t('highlights.upload.platformName')
                    : probe.platform}
                </bdi>
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-xs">
                {t('highlights.wizard.sourceDuration')}
              </dt>
              <dd dir="ltr" className="text-start">
                {formatHighlightTime(probe.durationMs)}
              </dd>
            </div>
            {probe.width === null || probe.height === null ? null : (
              <div>
                <dt className="text-muted-foreground text-xs">
                  {t('highlights.wizard.sourceQuality')}
                </dt>
                <dd dir="ltr" className="text-start">
                  {`${String(probe.width)}×${String(probe.height)}`}
                </dd>
              </div>
            )}
          </dl>
        </div>
      )}
    </div>
  );
}
