import { HttpStatus } from '@nestjs/common';

import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { BusinessException } from '../../../common/errors';
import { RUNTIME_V2_RESEARCH_MODE_UNSUPPORTED_CODE } from '../constants/runtime-v2-admission.constants';
import type { RuntimeStartDto } from '../dto/runtime-v2.dto';
import type { UserMessageMetadata } from '../types/user-message-metadata.types';
import { clientIntentField, researchChoiceFields } from './user-message-metadata.utility';

/**
 * Deep research is a separate paid job, admitted and charged by research-service
 * (ADR-307); an agent run cannot host it. Refused before anything is reserved,
 * stored or published, instead of being accepted and silently ignored.
 */
export function assertResearchModeRunnable(researchMode: ResearchMode | undefined): void {
  if (researchMode === ResearchMode.DEEP_RESEARCH) {
    throw new BusinessException(
      'Deep research cannot run inside an agent run; send it as an ordinary message',
      RUNTIME_V2_RESEARCH_MODE_UNSUPPORTED_CODE,
      HttpStatus.BAD_REQUEST,
    );
  }
}

/**
 * The carrier fields of a run start as stored on its first user message, under
 * the keys the ordinary send already uses (`clientIntent`, `researchMode`,
 * `researchProviderId`) plus `workspaceContext` and `readOnly`. `researchMode`
 * is the GATED mode, so an AUTO that the plan cannot use stores nothing. A
 * request with none of them yields `{}`: no key appears.
 */
export function runtimeStartCarrierMetadata(
  request: RuntimeStartDto,
  researchMode: ResearchMode | undefined,
): UserMessageMetadata {
  return {
    ...clientIntentField(request.clientIntent),
    ...researchChoiceFields({
      researchMode,
      researchProviderId: request.researchProviderId,
    }),
    ...(request.workspaceContext === undefined
      ? {}
      : { workspaceContext: request.workspaceContext }),
    ...(request.readOnly === true ? { readOnly: true as const } : {}),
    ...(request.chatTurn === true ? { chatTurn: true as const } : {}),
    ...(request.parentThreadId === undefined ? {} : { parentThreadId: request.parentThreadId }),
    ...(request.approvalCards === true ? { approvalCards: true as const } : {}),
    ...(request.outsideReading === true ? { outsideReading: true as const } : {}),
  };
}
