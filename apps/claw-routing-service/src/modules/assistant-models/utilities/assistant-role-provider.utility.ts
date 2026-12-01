import { BusinessException } from '../../../common/errors/business.exception';
import {
  ASSISTANT_ROLE_DIALABLE_PROVIDERS,
  ASSISTANT_ROLE_PROVIDER_NOT_SUPPORTED_CODE,
} from '../constants/assistant-role-provider.constants';
import type { AssistantModelRole } from '../../../generated/prisma';
import type { AssistantModelInput } from '../types/assistant-model.types';

/** A model the role's caller could never dial would be saved and silently ignored: refuse it. */
export function assertDialableProviders(
  role: AssistantModelRole,
  entries: readonly AssistantModelInput[],
): void {
  const dialable = ASSISTANT_ROLE_DIALABLE_PROVIDERS.get(role);
  if (dialable !== undefined && entries.some((entry) => !dialable.has(entry.provider))) {
    throw new BusinessException(
      `The ${role} role takes ${[...dialable].join(' or ')} models only`,
      ASSISTANT_ROLE_PROVIDER_NOT_SUPPORTED_CODE,
    );
  }
}
