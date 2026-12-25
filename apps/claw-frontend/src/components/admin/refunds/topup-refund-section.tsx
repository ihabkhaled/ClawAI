'use client';

import type { ReactElement } from 'react';

import { TopupRefundCard } from '@/components/admin/refunds/topup-refund-card';
import { Button } from '@/components/ui/button';
import { Pagination } from '@/components/ui/pagination';
import { useAdminTopupRefunds } from '@/hooks/admin/use-admin-topup-refunds';

export function TopupRefundSection(): ReactElement {
  const {
    transactions,
    total,
    totalPages,
    page,
    pageSize,
    setPage,
    setPageSize,
    isLoading,
    isError,
    error,
    retry,
    locale,
    t,
  } = useAdminTopupRefunds();

  return (
    <section aria-labelledby="topup-refunds-title" className="flex flex-col gap-4">
      <div>
        <h2 id="topup-refunds-title" className="text-lg font-semibold">
          {t('adminTopupRefunds.title')}
        </h2>
        <p className="text-muted-foreground text-sm">{t('adminTopupRefunds.description')}</p>
        <p className="text-muted-foreground text-sm">{t('adminTopupRefunds.sharedCredit')}</p>
      </div>

      {isLoading ? (
        <p className="text-muted-foreground text-sm">{t('adminTopupRefunds.loading')}</p>
      ) : null}

      {isError ? (
        <div
          role="alert"
          className="border-destructive/40 bg-destructive/10 text-destructive flex items-center justify-between gap-2 rounded-lg border p-3 text-sm"
        >
          <span>{error?.message || t('adminTopupRefunds.loadFailed')}</span>
          <Button type="button" size="sm" variant="outline" onClick={retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}

      {!isLoading && !isError && transactions.length === 0 ? (
        <p className="border-border bg-muted/20 text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">
          {t('adminTopupRefunds.empty')}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-4">
        {transactions.map((transaction) => (
          <TopupRefundCard key={transaction.id} transaction={transaction} locale={locale} t={t} />
        ))}
      </div>

      {total > 0 ? (
        <Pagination
          page={page}
          pageSize={pageSize}
          totalPages={totalPages}
          totalItems={total}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          t={t}
        />
      ) : null}
    </section>
  );
}
