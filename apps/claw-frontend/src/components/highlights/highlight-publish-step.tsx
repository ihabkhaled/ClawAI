import { HighlightAspect, HighlightYoutubeAvailability } from '@claw/shared-types';
import Link from 'next/link';

import { HighlightBlockerNotice } from '@/components/highlights/highlight-blocker-notice';
import { HighlightEstimateCard } from '@/components/highlights/highlight-estimate-card';
import { HighlightRightsField } from '@/components/highlights/highlight-rights-field';
import { HighlightTermsNotice } from '@/components/highlights/highlight-terms-notice';
import { HighlightUploadFields } from '@/components/highlights/highlight-upload-fields';
import { Checkbox } from '@/components/ui/checkbox';
import { HIGHLIGHTS_PANEL_PARAM, HIGHLIGHTS_YOUTUBE_PANEL } from '@/constants/highlight.constants';
import { ROUTES } from '@/constants/routes.constants';
import type { HighlightWizardStepProps } from '@/types/highlight-component.types';

/** Step 4: optional YouTube upload where it applies, then the price and the start. */
export function HighlightPublishStep({ wizard }: HighlightWizardStepProps): React.ReactElement {
  const { t, form, patch, start, youtube } = wizard;
  const applies = wizard.source.probe?.youtubeUpload === HighlightYoutubeAvailability.AVAILABLE;
  const patchPublish = (change: Partial<typeof form.publish>): void =>
    patch({ publish: { ...form.publish, ...change } });
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">{t('highlights.publish.downloadAlways')}</p>
      {applies ? (
        <fieldset className="border-border flex flex-col gap-3 rounded-lg border p-4">
          <legend className="px-1 text-sm font-semibold">{t('highlights.publish.title')}</legend>
          <HighlightRightsField
            id="highlight-rights"
            checked={start.rightsAccepted}
            onChange={start.setRightsAccepted}
            t={t}
          />
          <label className="flex items-start gap-2 text-sm">
            <Checkbox
              checked={form.publish.autoUpload}
              onCheckedChange={(checked) => patchPublish({ autoUpload: checked === true })}
            />
            <span>
              {t('highlights.publish.autoUploadLabel')}
              <span className="text-muted-foreground block text-xs">
                {t('highlights.publish.autoUploadHint')}
              </span>
            </span>
          </label>
          {form.publish.autoUpload ? (
            <>
              {form.aspect === HighlightAspect.BOTH ? (
                <p className="text-muted-foreground text-xs">
                  {t('highlights.publish.autoUploadBothNote')}
                </p>
              ) : null}
              <HighlightUploadFields
                idPrefix="highlight-auto"
                isAutomatic
                form={form.publish}
                patch={patchPublish}
                accounts={youtube.accounts}
                t={t}
              />
              <HighlightBlockerNotice blocker={start.blocker} t={t} />
              {!youtube.isLoading && youtube.accounts.length === 0 ? (
                <Link
                  className="text-sm underline"
                  href={`${ROUTES.HIGHLIGHTS}?${HIGHLIGHTS_PANEL_PARAM}=${HIGHLIGHTS_YOUTUBE_PANEL}`}
                >
                  {t('highlights.youtube.connect')}
                </Link>
              ) : null}
              <HighlightTermsNotice t={t} />
            </>
          ) : null}
        </fieldset>
      ) : (
        <HighlightBlockerNotice blocker={start.blocker} t={t} />
      )}
      <HighlightEstimateCard wizard={wizard} />
    </div>
  );
}
