import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import type { HighlightTiktokSectionProps } from '@/types/highlight-tiktok.types';
import { highlightTiktokDisclosureNoteKey } from '@/utilities/highlight-tiktok.utility';

/** TikTok's commercial content disclosure: off until the user turns it on. */
export function HighlightTiktokDisclosureFields({
  dialog,
}: HighlightTiktokSectionProps): React.ReactElement {
  const { t } = dialog;
  const { isOn, yourBrand, brandedContent } = dialog.form.disclosure;
  // An app TikTok has not reviewed can only post "Only me", which branded content may never be.
  const isBrandedBlocked = dialog.creator?.onlyPrivateAllowed === true;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <span id="highlight-tiktok-disclosure-label" className="text-sm font-medium">
          {t('highlights.tiktok.disclosureLabel')}
        </span>
        <Switch
          checked={isOn}
          onCheckedChange={(next) => dialog.setDisclosure({ isOn: next })}
          aria-labelledby="highlight-tiktok-disclosure-label"
          aria-describedby="highlight-tiktok-disclosure-hint"
        />
      </div>
      <p id="highlight-tiktok-disclosure-hint" className="text-muted-foreground text-xs">
        {t('highlights.tiktok.disclosureHint')}
      </p>
      {isOn ? (
        <div className="border-border flex flex-col gap-3 rounded-lg border p-3">
          <div className="flex items-start gap-2">
            <Checkbox
              id="highlight-tiktok-your-brand"
              checked={yourBrand}
              onCheckedChange={(next) => dialog.setDisclosure({ yourBrand: next === true })}
              aria-describedby="highlight-tiktok-your-brand-hint"
            />
            <div className="space-y-1">
              <label htmlFor="highlight-tiktok-your-brand" className="text-sm">
                {t('highlights.tiktok.yourBrand')}
              </label>
              <p id="highlight-tiktok-your-brand-hint" className="text-muted-foreground text-xs">
                {t('highlights.tiktok.yourBrandHint')}
              </p>
            </div>
          </div>
          <div className="flex items-start gap-2">
            <Checkbox
              id="highlight-tiktok-branded"
              checked={brandedContent}
              disabled={isBrandedBlocked}
              onCheckedChange={(next) => dialog.setDisclosure({ brandedContent: next === true })}
              aria-describedby="highlight-tiktok-branded-hint"
            />
            <div className="space-y-1">
              <label htmlFor="highlight-tiktok-branded" className="text-sm">
                {t('highlights.tiktok.brandedContent')}
              </label>
              <p id="highlight-tiktok-branded-hint" className="text-muted-foreground text-xs">
                {t(
                  isBrandedBlocked
                    ? 'highlights.tiktok.brandedUnaudited'
                    : 'highlights.tiktok.brandedContentHint',
                )}
              </p>
            </div>
          </div>
          <p role="status" className="text-sm">
            {t(highlightTiktokDisclosureNoteKey(dialog.form.disclosure))}
          </p>
        </div>
      ) : null}
    </div>
  );
}
