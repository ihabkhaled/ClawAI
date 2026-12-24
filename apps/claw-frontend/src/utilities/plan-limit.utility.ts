import { ApiErrorCode } from '@/enums';

/** The monthly plan limit: buying credit or trying again does not lift it, so neither is offered. */
export function isPlanLimitCode(code: string | null | undefined): boolean {
  return code === ApiErrorCode.PROVIDER_COST_BUDGET_EXCEEDED;
}
