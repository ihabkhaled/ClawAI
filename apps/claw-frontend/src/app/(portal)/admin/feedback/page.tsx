'use client';

import { Inbox } from 'lucide-react';
import { useState } from 'react';

import { AdminFeedbackBulkBar } from '@/components/admin/feedback/admin-feedback-bulk-bar';
import { AdminFeedbackCards } from '@/components/admin/feedback/admin-feedback-cards';
import { AdminFeedbackDetailDialog } from '@/components/admin/feedback/admin-feedback-detail-dialog';
import { AdminFeedbackFilters } from '@/components/admin/feedback/admin-feedback-filters';
import { AdminFeedbackTable } from '@/components/admin/feedback/admin-feedback-table';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { LoadingState } from '@/components/common/loading-state';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Pagination } from '@/components/ui/pagination';
import { LoadingStateVariant } from '@/enums/loading-state.enum';
import { useAdminFeedbackBulk } from '@/hooks/admin/feedback/use-admin-feedback-bulk';
import { useAdminFeedbackList } from '@/hooks/admin/feedback/use-admin-feedback-list';
import { useAdminFeedbackSelection } from '@/hooks/admin/feedback/use-admin-feedback-selection';
import { useTranslation } from '@/lib/i18n';

export default function AdminFeedbackPage(): React.ReactElement {
  const { t } = useTranslation();
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const {
    items,
    total,
    totalPages,
    page,
    pageSize,
    setPage,
    setPageSize,
    status,
    setStatus,
    type,
    setType,
    source,
    setSource,
    search,
    setSearch,
    counts,
    sort,
    isLoading,
    isError,
    refetch,
  } = useAdminFeedbackList();
  const selection = useAdminFeedbackSelection(items);
  const bulk = useAdminFeedbackBulk(selection);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('feedback.admin.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          <AdminFeedbackFilters
            status={status ?? 'all'}
            onStatusChange={(next) => setStatus(next === 'all' ? undefined : next)}
            type={type ?? 'all'}
            onTypeChange={(next) => setType(next === 'all' ? undefined : next)}
            source={source ?? 'all'}
            onSourceChange={(next) => setSource(next === 'all' ? undefined : next)}
            search={search}
            onSearchChange={setSearch}
            counts={counts ?? {}}
          />
        </CardContent>
      </Card>

      {isLoading ? <LoadingState variant={LoadingStateVariant.Table} rows={6} /> : null}
      {isError ? (
        <ErrorState title={t('feedback.admin.list.loadFailed')} onRetry={() => void refetch()} />
      ) : null}
      {!isLoading && !isError && items.length === 0 ? (
        <EmptyState icon={Inbox} title={t('feedback.admin.list.empty')} />
      ) : null}

      {items.length === 0 ? null : (
        <>
          <AdminFeedbackBulkBar
            selection={selection}
            targetStatus={bulk.targetStatus}
            onTargetStatusChange={bulk.setTargetStatus}
            onApply={bulk.apply}
            isApplying={bulk.isApplying}
          />
          <AdminFeedbackCards
            items={items}
            onSelect={setSelectedTicketId}
            selection={selection}
            sort={sort}
          />
          <Card className="hidden md:block">
            <CardContent className="pt-6">
              <AdminFeedbackTable
                items={items}
                onSelect={setSelectedTicketId}
                selection={selection}
                sort={sort}
              />
            </CardContent>
          </Card>
        </>
      )}

      <Pagination
        page={page}
        pageSize={pageSize}
        totalPages={totalPages}
        totalItems={total}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        t={t}
      />

      {selectedTicketId === null ? null : (
        <AdminFeedbackDetailDialog
          ticketId={selectedTicketId}
          open={selectedTicketId !== null}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedTicketId(null);
            }
          }}
        />
      )}
    </div>
  );
}
