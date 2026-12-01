'use client';

import type { ReactElement } from 'react';

import { SpeechCostTable } from '@/components/admin/speech-costs/speech-cost-table';
import { SpeechCostTotalsCards } from '@/components/admin/speech-costs/speech-cost-totals';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SPEECH_COST_DAY_OPTIONS } from '@/constants/speech-cost.constants';
import { useAdminSpeechCosts } from '@/hooks/admin/speech-costs/use-admin-speech-costs';

/** Platform speech-to-text costs (ADMIN_USAGE_VIEW, gated by ROUTE_PERMISSIONS). */
export default function AdminSpeechCostsPage(): ReactElement {
  const controller = useAdminSpeechCosts();
  const { t } = controller;
  return (
    <div className="flex min-w-0 flex-col gap-6 p-4 md:p-6">
      <PageHeader title={t('speechCosts.title')} description={t('speechCosts.description')} />
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="admin-speech-cost-days" className="text-foreground text-sm">
          {t('speechCosts.periodLabel')}
        </label>
        <Select
          name="admin-speech-cost-days"
          value={String(controller.days)}
          onValueChange={(value) => controller.setDays(Number(value))}
        >
          <SelectTrigger id="admin-speech-cost-days" className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SPEECH_COST_DAY_OPTIONS.map((days) => (
              <SelectItem key={days} value={String(days)}>
                {t('speechCosts.periodDays', { days })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-muted-foreground text-xs">{t('speechCosts.periodNote')}</span>
      </div>
      {controller.isLoading ? (
        <p role="status" className="text-muted-foreground text-sm">
          {t('speechCosts.loading')}
        </p>
      ) : null}
      {controller.isError ? (
        <div role="alert" className="text-destructive flex items-center justify-between gap-3">
          <span className="text-sm">{t('speechCosts.error')}</span>
          <Button variant="outline" size="sm" onClick={controller.retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      {controller.cards.length > 0 ? <SpeechCostTotalsCards cards={controller.cards} /> : null}
      {controller.isEmpty ? (
        <p className="text-muted-foreground text-sm">{t('speechCosts.empty')}</p>
      ) : null}
      {controller.tables.length > 0 ? (
        <>
          <p className="text-muted-foreground text-sm">{t('speechCosts.help')}</p>
          {controller.tables.map((table) => (
            <SpeechCostTable key={table.id} table={table} />
          ))}
        </>
      ) : null}
    </div>
  );
}
