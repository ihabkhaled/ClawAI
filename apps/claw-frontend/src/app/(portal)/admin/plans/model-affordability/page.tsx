'use client';

import Link from 'next/link';
import type { ReactElement } from 'react';

import { AccessDenied } from '@/components/admin/access-denied';
import { PlanAffordabilityCard } from '@/components/admin/plans/plan-affordability-card';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AFFORDABILITY_DRAFT_ERROR_KEYS } from '@/constants/plan-affordability.constants';
import { ROUTES } from '@/constants/routes.constants';
import { UserRole } from '@/enums';
import { usePlanAffordabilityPage } from '@/hooks/plans/use-plan-affordability-page';

export default function PlanAffordabilityPage(): ReactElement {
  const {
    t,
    locale,
    user,
    draft,
    setDraft,
    onPreview,
    draftErrors,
    data,
    isLoading,
    isError,
    groups,
    isLoadingModels,
    isSaving,
    onSave,
  } = usePlanAffordabilityPage();

  if (user && user.role !== UserRole.ADMIN) {
    return <AccessDenied t={t} />;
  }

  return (
    <div className="flex flex-col gap-6 p-6">
      <PageHeader
        title={t('planAffordability.title')}
        description={t('planAffordability.description')}
        actions={
          <Button asChild variant="outline">
            <Link href={ROUTES.ADMIN_SETTINGS}>{t('planAffordability.settingsLink')}</Link>
          </Button>
        }
      />

      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          onPreview();
        }}
      >
        <label className="flex flex-col gap-1 text-xs">
          <span>{t('planAffordability.tokensLabel')}</span>
          <Input
            inputMode="numeric"
            value={draft.tokens}
            placeholder={data === undefined ? '' : String(data.tokens)}
            onChange={(event) => setDraft({ ...draft, tokens: event.target.value })}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span>{t('planAffordability.inputShareLabel')}</span>
          <Input
            inputMode="decimal"
            value={draft.inputShare}
            placeholder={data === undefined ? '' : String(data.inputShareBps / 100)}
            onChange={(event) => setDraft({ ...draft, inputShare: event.target.value })}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span>{t('planAffordability.periodLabel')}</span>
          <Input
            inputMode="numeric"
            value={draft.periodDays}
            placeholder={data === undefined ? '' : String(data.periodDays)}
            onChange={(event) => setDraft({ ...draft, periodDays: event.target.value })}
          />
        </label>
        <Button type="submit" className="touch:min-h-11">
          {t('planAffordability.preview')}
        </Button>
      </form>
      {draftErrors.map((field) => (
        <p key={field} role="alert" className="text-destructive text-sm">
          {t(AFFORDABILITY_DRAFT_ERROR_KEYS[field])}
        </p>
      ))}

      {isLoading ? (
        <p className="text-muted-foreground text-sm">{t('planAffordability.loading')}</p>
      ) : null}
      {isError ? (
        <p role="alert" className="text-destructive text-sm">
          {t('planAffordability.error')}
        </p>
      ) : null}

      {data === undefined ? null : (
        <>
          <p role="status" className="text-sm font-medium">
            {t(data.enabled ? 'planAffordability.ruleOn' : 'planAffordability.ruleOff')}
          </p>
          {data.pricesAvailable ? null : (
            <p role="alert" className="text-destructive text-sm">
              {t('planAffordability.pricesUnavailable')}
            </p>
          )}
          {data.plans.map((plan) => (
            <PlanAffordabilityCard
              key={plan.planId}
              plan={plan}
              neededTokens={data.tokens}
              groups={groups}
              isLoadingModels={isLoadingModels}
              isSaving={isSaving}
              onSave={onSave}
              locale={locale}
              t={t}
            />
          ))}
        </>
      )}
    </div>
  );
}
