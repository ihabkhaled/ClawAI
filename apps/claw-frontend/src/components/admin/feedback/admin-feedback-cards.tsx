'use client';

import { Paperclip } from 'lucide-react';

import { AdminFeedbackReporter } from '@/components/admin/feedback/admin-feedback-reporter';
import { AdminFeedbackSourceBadge } from '@/components/admin/feedback/admin-feedback-source-badge';
import { AdminFeedbackStatusBadge } from '@/components/admin/feedback/admin-feedback-status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { useTranslation } from '@/lib/i18n';
import type { AdminFeedbackListProps } from '@/types/feedback-props.types';
import { formatDateTimeSafe } from '@/utilities/date.utility';
import { feedbackTypeLabelKey } from '@/utilities/feedback-label.utility';

export function AdminFeedbackCards({ items, onSelect, selection }: AdminFeedbackListProps) {
  const { t } = useTranslation();

  const getTypeLabel = (type: string) => {
    return t(feedbackTypeLabelKey(type));
  };

  return (
    <div className="space-y-3 md:hidden">
      {items.map((item) => (
        <Card key={item.id} className="min-w-0 overflow-hidden">
          <label className="flex min-h-11 items-center gap-2 px-4 pt-3 text-sm">
            <Checkbox
              checked={selection.selectedIds.includes(item.id)}
              onCheckedChange={() => selection.toggle(item.id)}
              aria-label={t('feedback.admin.bulk.selectRow', { ticket: item.ticketNumber })}
            />
            <bdi className="text-muted-foreground">{item.ticketNumber}</bdi>
          </label>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onSelect(item.id)}
            className="h-auto w-full flex-col items-stretch p-0 text-start whitespace-normal"
          >
            <CardHeader className="w-full pb-2">
              <div className="flex items-start justify-between gap-2">
                <CardTitle dir="auto" className="min-w-0 text-base [overflow-wrap:anywhere]">
                  {item.title}
                </CardTitle>
                {item.attachments.length > 0 && (
                  <Paperclip
                    className="h-4 w-4 text-gray-500"
                    aria-label={t('feedback.admin.hasAttachments')}
                  />
                )}
              </div>
            </CardHeader>
            <CardContent className="w-full min-w-0">
              <div className="space-y-2">
                <div className="text-muted-foreground text-sm">{getTypeLabel(item.type)}</div>
                <AdminFeedbackReporter name={item.reporterName} email={item.reporterEmail} />
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <AdminFeedbackStatusBadge status={item.status} />
                    <AdminFeedbackSourceBadge source={item.source} />
                  </div>
                  <span className="text-muted-foreground text-xs">
                    {t('feedback.admin.updated')}: {formatDateTimeSafe(item.updatedAt)}
                  </span>
                </div>
              </div>
            </CardContent>
          </Button>
        </Card>
      ))}
    </div>
  );
}
