'use client';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { FEEDBACK_STATUS_TABS } from '@/constants/feedback.constants';
import { useTranslation } from '@/lib/i18n';
import type { AdminFeedbackBulkBarProps } from '@/types/feedback-props.types';

export function AdminFeedbackBulkBar({
  selection,
  targetStatus,
  onTargetStatusChange,
  onApply,
  isApplying,
}: AdminFeedbackBulkBarProps) {
  const { t } = useTranslation();
  const count = selection.selectedIds.length;

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="feedback-bulk-bar">
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <Checkbox checked={selection.allSelected} onCheckedChange={selection.toggleAll} />
        {t('feedback.admin.bulk.selectAll')}
      </label>
      {count === 0 ? null : (
        <>
          <span className="text-muted-foreground text-sm" aria-live="polite">
            {t('feedback.admin.bulk.selected', { count })}
          </span>
          <Select value={targetStatus} onValueChange={onTargetStatusChange}>
            <SelectTrigger
              className="w-full sm:w-[200px]"
              aria-label={t('feedback.admin.bulk.status')}
              data-testid="feedback-bulk-status"
            >
              <SelectValue placeholder={t('feedback.admin.bulk.status')} />
            </SelectTrigger>
            <SelectContent>
              {FEEDBACK_STATUS_TABS.filter((tab) => tab.value !== 'all').map((tab) => (
                <SelectItem key={tab.value} value={tab.value}>
                  {t(tab.labelKey)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            size="sm"
            onClick={onApply}
            disabled={targetStatus === '' || isApplying}
            isLoading={isApplying}
          >
            {t('feedback.admin.bulk.apply')}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={selection.clear}>
            {t('feedback.admin.bulk.clear')}
          </Button>
        </>
      )}
    </div>
  );
}
