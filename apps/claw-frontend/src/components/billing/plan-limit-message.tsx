'use client';

import { useCreditContinuesPastLimit } from '@/hooks/credit/use-credit-continues-past-limit';
import type { PlanLimitMessageProps } from '@/types/credit-component.types';

/** The monthly limit sentence, naming credit only while credit would really help. */
export function PlanLimitMessage({ messageKey, t }: PlanLimitMessageProps): React.ReactElement {
  const continues = useCreditContinuesPastLimit();
  return <>{t(continues ? `${messageKey}Credit` : messageKey)}</>;
}
