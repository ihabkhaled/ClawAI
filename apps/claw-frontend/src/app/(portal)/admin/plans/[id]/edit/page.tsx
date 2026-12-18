'use client';

import type { ReactElement } from 'react';

import { AccessDenied } from '@/components/admin/access-denied';
import { PlanForm } from '@/components/admin/plans/plan-form';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { UserRole } from '@/enums';
import { usePlanFormPage } from '@/hooks/plans/use-plan-form-page';

export default function EditPlanPage(): ReactElement {
  const {
    t,
    user,
    plan,
    form,
    paygCreditPreview,
    deepResearchSizeFacts,
    isLoading,
    isError,
    error,
    isSubmitting,
    submitError,
    onSubmit,
    onCancel,
    onRetry,
  } = usePlanFormPage();

  if (user && user.role !== UserRole.ADMIN) {
    return <AccessDenied t={t} />;
  }

  return (
    <div className="flex flex-col gap-6 p-6">
      <PageHeader
        title={t('adminPlans.edit.title')}
        description={plan?.name ?? t('adminPlans.edit.description')}
      />

      {isLoading ? (
        <p className="text-muted-foreground text-sm">{t('adminPlans.loading')}</p>
      ) : null}

      {isError ? (
        <div
          className="border-destructive/40 bg-destructive/10 text-destructive flex items-center justify-between gap-2 rounded-lg border p-3 text-sm"
          role="alert"
        >
          <span>{error?.message ?? t('adminPlans.error')}</span>
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}

      {!isLoading && !isError ? (
        <PlanForm
          state={form.state}
          fieldErrors={form.fieldErrors}
          setField={form.setField}
          paygCreditPreview={paygCreditPreview}
          deepResearchSizeFacts={deepResearchSizeFacts}
          onSubmit={onSubmit}
          onCancel={onCancel}
          isSubmitting={isSubmitting}
          isEdit
          submitErrorMessage={submitError?.message ?? null}
          t={t}
        />
      ) : null}
    </div>
  );
}
