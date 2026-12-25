'use client';

import { Paperclip } from 'lucide-react';

import { AdminFeedbackReporter } from '@/components/admin/feedback/admin-feedback-reporter';
import { AdminFeedbackSortHeader } from '@/components/admin/feedback/admin-feedback-sort-header';
import { AdminFeedbackSourceBadge } from '@/components/admin/feedback/admin-feedback-source-badge';
import { AdminFeedbackStatusBadge } from '@/components/admin/feedback/admin-feedback-status-badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { FeedbackSortField } from '@/enums';
import { useTranslation } from '@/lib/i18n';
import type { AdminFeedbackListProps } from '@/types/feedback-props.types';
import { formatDateTimeSafe } from '@/utilities/date.utility';
import { feedbackTypeLabelKey } from '@/utilities/feedback-label.utility';

export function AdminFeedbackTable({ items, onSelect, selection, sort }: AdminFeedbackListProps) {
  const { t } = useTranslation();

  const getTypeLabel = (type: string) => {
    return t(feedbackTypeLabelKey(type));
  };

  return (
    <div className="hidden overflow-x-auto md:block">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-10">
              <Checkbox
                checked={selection.allSelected}
                onCheckedChange={selection.toggleAll}
                aria-label={t('feedback.admin.bulk.selectAll')}
              />
            </TableHead>
            <AdminFeedbackSortHeader
              field={FeedbackSortField.TICKET_NUMBER}
              label={t('feedback.admin.table.ticket')}
              sort={sort}
            />
            <TableHead>{t('feedback.admin.table.title')}</TableHead>
            <TableHead>{t('feedback.admin.table.reporter')}</TableHead>
            <TableHead>{t('feedback.admin.table.source')}</TableHead>
            <TableHead>{t('feedback.admin.table.status')}</TableHead>
            <AdminFeedbackSortHeader
              field={FeedbackSortField.CREATED_AT}
              label={t('feedback.admin.table.created')}
              sort={sort}
            />
            <AdminFeedbackSortHeader
              field={FeedbackSortField.UPDATED_AT}
              label={t('feedback.admin.table.updated')}
              sort={sort}
            />
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow
              key={item.id}
              data-state={selection.selectedIds.includes(item.id) ? 'selected' : undefined}
            >
              <TableCell>
                <Checkbox
                  checked={selection.selectedIds.includes(item.id)}
                  onCheckedChange={() => selection.toggle(item.id)}
                  aria-label={t('feedback.admin.bulk.selectRow', { ticket: item.ticketNumber })}
                />
              </TableCell>
              <TableCell>
                <Button
                  type="button"
                  variant="link"
                  onClick={() => onSelect(item.id)}
                  className="h-auto p-0 font-medium whitespace-nowrap"
                >
                  <bdi>{item.ticketNumber}</bdi>
                </Button>
              </TableCell>
              <TableCell className="max-w-[20rem] min-w-[12rem] whitespace-normal">
                <div className="flex items-center gap-2">
                  <span
                    dir="auto"
                    className="line-clamp-2 min-w-0 font-medium [overflow-wrap:anywhere]"
                  >
                    {item.title}
                  </span>
                  {item.attachments.length > 0 && (
                    <Paperclip
                      className="text-muted-foreground h-4 w-4 shrink-0"
                      aria-label={t('feedback.admin.hasAttachments')}
                    />
                  )}
                </div>
                <div className="text-muted-foreground text-xs">{getTypeLabel(item.type)}</div>
              </TableCell>
              <TableCell className="min-w-[13rem]">
                <AdminFeedbackReporter name={item.reporterName} email={item.reporterEmail} />
              </TableCell>
              <TableCell>
                <AdminFeedbackSourceBadge source={item.source} />
              </TableCell>
              <TableCell>
                <AdminFeedbackStatusBadge status={item.status} />
              </TableCell>
              <TableCell className="text-xs">{formatDateTimeSafe(item.createdAt)}</TableCell>
              <TableCell className="text-xs">{formatDateTimeSafe(item.updatedAt)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
