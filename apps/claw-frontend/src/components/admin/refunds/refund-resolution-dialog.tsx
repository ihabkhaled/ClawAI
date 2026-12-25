'use client';

import type { FormEvent, ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  GATEWAY_REFUND_STATE_LABEL_KEYS,
  REFUND_RESOLUTION_OUTCOME_LABEL_KEYS,
} from '@/constants/refund-resolution.constants';
import { RefundResolutionOutcome } from '@/enums/refund-resolution-outcome.enum';
import { useRefundResolution } from '@/hooks/admin/use-refund-resolution';
import type { RefundResolutionDialogProps } from '@/types/refund-resolution.types';

export function RefundResolutionDialog({ refundId, t }: RefundResolutionDialogProps): ReactElement {
  const resolution = useRefundResolution(refundId);

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    resolution.submit();
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={() => resolution.setIsOpen(true)}>
        {t('adminRefunds.resolveAction')}
      </Button>
      <Dialog open={resolution.isOpen} onOpenChange={resolution.setIsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('adminRefunds.resolveTitle')}</DialogTitle>
            <DialogDescription>{t('adminRefunds.resolveDescription')}</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={submit}>
            <p role="status" className="bg-muted rounded-md p-2 text-sm">
              {resolution.gatewayState === null
                ? t('adminRefunds.gatewayChecking')
                : t(GATEWAY_REFUND_STATE_LABEL_KEYS[resolution.gatewayState])}
            </p>
            <fieldset className="space-y-2">
              {Object.values(RefundResolutionOutcome).map((value) => (
                <label key={value} className="flex items-start gap-2 text-sm">
                  <input
                    type="radio"
                    name={`resolution-${refundId}`}
                    checked={resolution.outcome === value}
                    onChange={() => resolution.setOutcome(value)}
                  />
                  <span>{t(REFUND_RESOLUTION_OUTCOME_LABEL_KEYS[value])}</span>
                </label>
              ))}
            </fieldset>
            {resolution.outcome === RefundResolutionOutcome.REFUNDED ? (
              <label className="block space-y-2 text-sm font-medium">
                <span>{t('adminRefunds.resolveReference')}</span>
                <Input
                  autoComplete="off"
                  maxLength={128}
                  value={resolution.reference}
                  onChange={(event) => resolution.setReference(event.target.value)}
                />
              </label>
            ) : null}
            <label className="block space-y-2 text-sm font-medium">
              <span>{t('adminRefunds.resolveNote')}</span>
              <Textarea
                maxLength={500}
                value={resolution.note}
                onChange={(event) => resolution.setNote(event.target.value)}
              />
            </label>
            {resolution.isInvalid ? (
              <p role="alert" className="text-destructive text-sm">
                {t('adminRefunds.resolveInvalid')}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="submit" disabled={resolution.isPending}>
                {t('adminRefunds.resolveConfirm')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
