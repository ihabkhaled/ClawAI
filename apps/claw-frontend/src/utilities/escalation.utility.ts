import { EscalationChainStatus } from '@/enums';
import type { EscalationChainStep } from '@/types';
import type { ModelPickerGroup } from '@/types/component.types';
import { decodeModelValue } from '@/utilities/model-selector.utility';

export type EscalationStatusBadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline';

export function isModelInChain(
  chain: EscalationChainStep[],
  provider: string,
  model: string,
): boolean {
  return chain.some((m) => m.provider === provider && m.model === model);
}

/** What can still be added to a chain: no image generators, nothing it already holds. */
export function escalationPickerGroups(
  groups: ModelPickerGroup[],
  chain: EscalationChainStep[],
): ModelPickerGroup[] {
  return groups
    .filter((group) => !group.key.startsWith('IMAGE_'))
    .map((group) => ({
      ...group,
      options: group.options.filter((option) => {
        const decoded = decodeModelValue(option.value);
        return decoded !== null && !isModelInChain(chain, decoded.provider, decoded.model);
      }),
    }))
    .filter((group) => group.options.length > 0);
}

export function getEscalationStatusBadgeVariant(
  status: EscalationChainStatus,
): EscalationStatusBadgeVariant {
  if (status === EscalationChainStatus.SINGLE_STEP) {
    return 'default';
  }
  if (status === EscalationChainStatus.RESOLVED_AT_STEP) {
    return 'secondary';
  }
  return 'destructive';
}

export function getEscalationStatusLabel(
  status: EscalationChainStatus,
  t: (key: string) => string,
): string {
  if (status === EscalationChainStatus.SINGLE_STEP) {
    return t('escalation.statusSingleStep');
  }
  if (status === EscalationChainStatus.RESOLVED_AT_STEP) {
    return t('escalation.statusResolved');
  }
  return t('escalation.statusExhausted');
}
