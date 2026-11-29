import { Injectable } from '@nestjs/common';
import type { HighlightModelAdmissionView, HighlightModelRef } from '@claw/shared-types';

import type { ModelGatewayPort } from '../../contracts/ports/highlight-model-gateway.port';
import type {
  HighlightModelResult,
  HighlightPickedModelRequest,
  HighlightPlatformModelRequest,
} from '../../contracts/types/highlight-model.types';
import { HighlightModelAdmissionManager } from '../managers/highlight-model-admission.manager';
import { HighlightPickedCallManager } from '../managers/highlight-picked-call.manager';
import { HighlightPlatformCallManager } from '../managers/highlight-platform-call.manager';

/** ModelGatewayPort (HIGHLIGHT_MODEL_GATEWAY_PORT): every model call of the pipeline. */
@Injectable()
export class HighlightModelGatewayService implements ModelGatewayPort {
  constructor(
    private readonly platform: HighlightPlatformCallManager,
    private readonly picked: HighlightPickedCallManager,
    private readonly admission: HighlightModelAdmissionManager,
  ) {}

  invokePlatform<TReply>(
    request: HighlightPlatformModelRequest<TReply>,
  ): Promise<HighlightModelResult<TReply>> {
    return this.platform.invoke(request);
  }

  invokePicked<TReply>(
    request: HighlightPickedModelRequest<TReply>,
  ): Promise<HighlightModelResult<TReply>> {
    return this.picked.invoke(request);
  }

  admitPicks(
    userId: string,
    picks: readonly HighlightModelRef[],
  ): Promise<HighlightModelAdmissionView[]> {
    return this.admission.admit(userId, picks);
  }
}
