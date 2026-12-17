import Link from 'next/link';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DEEP_RESEARCH_GATE_BODY_KEYS,
  DEEP_RESEARCH_GATE_TITLE_KEYS,
} from '@/constants/deep-research-chat.constants';
import { ROUTES } from '@/constants/routes.constants';
import { DeepResearchGateKind } from '@/enums/deep-research-chat.enum';
import { useTranslation } from '@/lib/i18n';
import type { DeepResearchGateDialogProps } from '@/types/deep-research-chat.types';

/**
 * The box before a Deep research send. Warnings (weak model, allowance), the paid confirmation shown
 * every time with the server's price, and the refusals with the top-up link.
 */
export function DeepResearchGateDialog({
  gate,
  open,
  onConfirm,
  onClose,
}: DeepResearchGateDialogProps): React.ReactElement | null {
  const { t } = useTranslation();
  if (gate === null) {
    return null;
  }
  const price = gate.price ?? '';
  const isPaid = gate.kind === DeepResearchGateKind.PAID;
  const canStart = isPaid || gate.kind === DeepResearchGateKind.WARN;
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md" data-testid="deep-research-gate">
        <DialogHeader>
          <DialogTitle>{t(DEEP_RESEARCH_GATE_TITLE_KEYS[gate.kind], { price })}</DialogTitle>
          {gate.kind === DeepResearchGateKind.BLOCKED ? null : (
            <DialogDescription>
              {t(DEEP_RESEARCH_GATE_BODY_KEYS[gate.kind], { price })}
            </DialogDescription>
          )}
        </DialogHeader>
        {gate.notices.length > 0 ? (
          <ul className="flex flex-col gap-2 text-sm">
            {gate.notices.map((notice) => (
              <li
                key={notice.key}
                className="border-warning/40 bg-warning/10 rounded-md border p-2"
              >
                {t(notice.key, notice.params)}
              </li>
            ))}
          </ul>
        ) : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>
            {canStart ? t('common.cancel') : t('common.close')}
          </Button>
          {gate.kind === DeepResearchGateKind.NO_CREDIT ? (
            <Button asChild>
              <Link href={ROUTES.BILLING}>{t('deepResearchChat.gate.topUp')}</Link>
            </Button>
          ) : null}
          {canStart ? (
            <Button onClick={onConfirm} data-testid="deep-research-gate-confirm">
              {isPaid
                ? t('deepResearchChat.gate.payAndStart', { price })
                : t('deepResearchChat.gate.startAnyway')}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
