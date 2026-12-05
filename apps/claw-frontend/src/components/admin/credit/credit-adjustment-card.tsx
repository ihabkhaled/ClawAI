'use client';

import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { CreditAdjustmentCardProps } from '@/types/admin-credit-components.types';

export function CreditAdjustmentCard({
  form,
  isPending,
  error,
  onSubmit,
  t,
}: CreditAdjustmentCardProps): ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('adminCredit.form.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="admin-credit-user-id">
              {t('adminCredit.form.userId')}
            </label>
            <Input
              id="admin-credit-user-id"
              autoComplete="off"
              value={form.state.userId}
              onChange={(event) => form.setField('userId', event.target.value)}
              aria-invalid={form.fieldErrors.userId !== undefined}
            />
            <p className="text-muted-foreground text-xs">{t('adminCredit.form.userIdHint')}</p>
            {form.fieldErrors.userId === undefined ? null : (
              <p role="alert" className="text-destructive text-xs">
                {form.fieldErrors.userId}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="admin-credit-amount">
              {t('adminCredit.form.amount')}
            </label>
            <Input
              id="admin-credit-amount"
              inputMode="decimal"
              autoComplete="off"
              value={form.state.amountMajor}
              onChange={(event) => form.setField('amountMajor', event.target.value)}
              aria-invalid={form.fieldErrors.amountMajor !== undefined}
            />
            <p className="text-muted-foreground text-xs">{t('adminCredit.form.amountHint')}</p>
            {form.fieldErrors.amountMajor === undefined ? null : (
              <p role="alert" className="text-destructive text-xs">
                {form.fieldErrors.amountMajor}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="admin-credit-reason">
              {t('adminCredit.form.reason')}
            </label>
            <Textarea
              id="admin-credit-reason"
              rows={3}
              value={form.state.reason}
              onChange={(event) => form.setField('reason', event.target.value)}
              aria-invalid={form.fieldErrors.reason !== undefined}
            />
            <p className="text-muted-foreground text-xs">{t('adminCredit.form.reasonHint')}</p>
            {form.fieldErrors.reason === undefined ? null : (
              <p role="alert" className="text-destructive text-xs">
                {form.fieldErrors.reason}
              </p>
            )}
          </div>
          {error === null ? null : (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <Button type="submit" disabled={isPending}>
            {isPending ? t('adminCredit.form.submitting') : t('adminCredit.form.submit')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
