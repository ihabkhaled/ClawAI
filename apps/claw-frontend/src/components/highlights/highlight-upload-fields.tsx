import { HighlightVisibility } from '@claw/shared-types';

import { HighlightDeclarationField } from '@/components/highlights/highlight-declaration-field';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { HighlightEnumSection } from '@/enums/highlight.enum';
import type { HighlightUploadFieldsProps } from '@/types/highlight-component.types';
import { highlightEnumKey } from '@/utilities/highlight-format.utility';

/**
 * Account, visibility and the three YouTube declarations, shared by the wizard and the dialog.
 * Visibility starts private; making automatic uploads public carries a warning (ADR-270).
 */
export function HighlightUploadFields({
  idPrefix,
  isAutomatic,
  form,
  patch,
  accounts,
  t,
  visibilityLockNoteId,
}: HighlightUploadFieldsProps): React.ReactElement {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="space-y-1">
        <label htmlFor={`${idPrefix}-account`} className="text-sm font-medium">
          {t('highlights.publish.accountLabel')}
        </label>
        <Select
          name={`${idPrefix}-account`}
          value={form.accountId}
          onValueChange={(accountId) => patch({ accountId })}
        >
          <SelectTrigger id={`${idPrefix}-account`}>
            <SelectValue placeholder={t('highlights.publish.needsAccount')} />
          </SelectTrigger>
          <SelectContent>
            {accounts.map((account) => (
              <SelectItem key={account.id} value={account.id}>
                {account.channelTitle}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <label htmlFor={`${idPrefix}-visibility`} className="text-sm font-medium">
          {t('highlights.publish.visibilityLabel')}
        </label>
        <Select
          name={`${idPrefix}-visibility`}
          value={form.visibility}
          disabled={visibilityLockNoteId !== undefined}
          onValueChange={(value) =>
            patch({
              visibility:
                Object.values(HighlightVisibility).find((item) => item === value) ??
                HighlightVisibility.PRIVATE,
            })
          }
        >
          <SelectTrigger
            id={`${idPrefix}-visibility`}
            aria-describedby={isAutomatic ? `${idPrefix}-visibility-note` : visibilityLockNoteId}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.values(HighlightVisibility).map((item) => (
              <SelectItem key={item} value={item}>
                {t(highlightEnumKey(HighlightEnumSection.VISIBILITY, item))}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {isAutomatic ? (
        <div id={`${idPrefix}-visibility-note`} className="space-y-1 sm:col-span-2">
          <p className="text-muted-foreground text-xs">
            {t('highlights.publish.autoUploadVisibilityHint')}
          </p>
          {form.visibility === HighlightVisibility.PUBLIC ? (
            <p role="status" className="text-destructive text-sm font-medium">
              {t('highlights.publish.autoUploadPublicNote')}
            </p>
          ) : null}
        </div>
      ) : null}
      <p className="text-muted-foreground text-xs sm:col-span-2">
        {t('highlights.publish.declarationsHint')}
      </p>
      <HighlightDeclarationField
        id={`${idPrefix}-kids`}
        label={t('highlights.publish.madeForKidsLabel')}
        value={form.madeForKids}
        onChange={(madeForKids) => patch({ madeForKids })}
        t={t}
      />
      <HighlightDeclarationField
        id={`${idPrefix}-paid`}
        label={t('highlights.publish.paidPromotionLabel')}
        value={form.paidPromotion}
        onChange={(paidPromotion) => patch({ paidPromotion })}
        t={t}
      />
      <HighlightDeclarationField
        id={`${idPrefix}-synthetic`}
        label={t('highlights.publish.syntheticMediaLabel')}
        value={form.syntheticMedia}
        onChange={(syntheticMedia) => patch({ syntheticMedia })}
        t={t}
      />
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <Checkbox
          checked={form.notifySubscribers}
          onCheckedChange={(checked) => patch({ notifySubscribers: checked === true })}
        />
        {t('highlights.publish.notifySubscribers')}
      </label>
    </div>
  );
}
