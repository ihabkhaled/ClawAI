'use client';

import type { ReactElement } from 'react';

import { WatchdogAiAnalysisCard } from '@/components/admin/watchdog/watchdog-ai-analysis-card';
import { WatchdogAiSettingsForm } from '@/components/admin/watchdog/watchdog-ai-settings-form';
import { WatchdogQueryStateNotice } from '@/components/admin/watchdog/watchdog-query-state';
import { useWatchdogAiPage } from '@/hooks/admin/use-watchdog-ai-page';

/** `/admin/security/watchdog/ai` */
export default function AdminSecurityWatchdogAiPage(): ReactElement {
  const { t, canManage, overview, form, change, isValid, save, isSaving } = useWatchdogAiPage();
  const data = overview.data;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t('adminWatchdog.ai.title')}</h2>
        <p className="text-muted-foreground text-sm">{t('adminWatchdog.ai.description')}</p>
        <p className="border-border bg-muted rounded-md border p-3 text-sm font-medium">
          {t('adminWatchdog.ai.advisory')}
        </p>
        <WatchdogQueryStateNotice
          state={overview}
          loadingLabel={t('adminWatchdog.ai.loading')}
          failedLabel={t('adminWatchdog.ai.loadFailed')}
          t={t}
        />
        {data === null || form === null ? null : (
          <>
            <p className="text-sm">
              {t('adminWatchdog.ai.spentToday', {
                spent: data.today.spentUsd.toFixed(4),
                cap: data.settings.dailyCapUsd.toFixed(2),
                calls: String(data.today.calls),
                max: String(data.today.maxCalls),
              })}
            </p>
            <WatchdogAiSettingsForm
              form={form}
              providers={data.providers}
              onChange={change}
              onSave={save}
              isValid={isValid}
              isSaving={isSaving}
              disabled={!canManage}
              t={t}
            />
          </>
        )}
      </section>
      {data === null ? null : (
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold">{t('adminWatchdog.ai.recentTitle')}</h3>
          {data.analyses.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t('adminWatchdog.ai.recentEmpty')}</p>
          ) : null}
          <ul className="flex flex-col gap-2">
            {data.analyses.map((analysis) => (
              <li
                key={analysis.alertId}
                className="border-border bg-card rounded-lg border p-3 text-sm"
              >
                <WatchdogAiAnalysisCard analysis={analysis} t={t} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
