import { HttpStatus, Injectable } from '@nestjs/common';
import type { UserEntitlements } from '@claw/shared-entitlements';

import { AppConfig } from '../../../app/config/app.config';
import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { BusinessException } from '../../../common/errors';
import type { HttpResponse } from '../../../common/types';
import { httpRequest } from '../../../common/utilities/http-client.utility';
import { buildInterServiceAuthHeader } from '../../../common/utilities/inter-service-auth.utility';
import { DEFAULT_MAX_OUTPUT_TOKENS } from '../constants/execution-fast-path.constants';
import {
  RUNTIME_V2_ADMISSION_PASSTHROUGH,
  RUNTIME_V2_ADMISSION_PATH,
  RUNTIME_V2_ADMISSION_TIMEOUT_MS,
  RUNTIME_V2_PLAN_ROUTING_HEADER,
  RUNTIME_V2_PLAN_ROUTING_HEADER_ON,
} from '../constants/runtime-v2-access.constants';
import type { RuntimeStartDto } from '../dto/runtime-v2.dto';
import {
  type RuntimeV2AdmissionAck,
  runtimeV2AdmissionAckSchema,
  runtimeV2AdmissionRefusalSchema,
} from '../types/runtime-v2-access.types';
import { resolveRuntimeRouting } from '../utilities/runtime-v2-routing.utility';
import { estimateTokensFromText } from '../utilities/token-estimator.utility';
import { AccessControlService } from './access-control.service';

@Injectable()
export class RuntimeV2AccessService {
  constructor(private readonly accessControl: AccessControlService) {}

  /** The owner's plan at the start: its daily message limit and what AUTO may route to. */
  entitlementsFor(userId: string): Promise<UserEntitlements> {
    return this.accessControl.entitlementsFor(userId);
  }

  async reserveStart(userId: string, request: RuntimeStartDto): Promise<RuntimeV2AdmissionAck> {
    // The context counts like the prompt: the quota and plan admission must see every byte the model will read.
    const estimatedTokens =
      estimateTokensFromText(request.prompt + (request.workspaceContext ?? '')) +
      DEFAULT_MAX_OUTPUT_TOKENS;
    const routing = resolveRuntimeRouting(request.provider, request.model, request.routingMode);
    const response = await this.requestAdmission(
      '',
      {
        userId,
        requestId: request.clientRequestId,
        provider: request.provider,
        model: request.model,
        estimatedTokens,
      },
      // No pinned provider means AUTO, which this build routes with the plan.
      routing.provider === undefined
        ? { [RUNTIME_V2_PLAN_ROUTING_HEADER]: RUNTIME_V2_PLAN_ROUTING_HEADER_ON }
        : {},
    );
    if (!response.ok) this.throwAdmissionError(response.status, response.data);
    const acknowledgement = runtimeV2AdmissionAckSchema.safeParse(response.data);
    if (!acknowledgement.success || acknowledgement.data.requestId !== request.clientRequestId) {
      throw this.unavailable();
    }
    return acknowledgement.data;
  }

  /**
   * The research mode a run may use, by the same gate as the ordinary send: a named mode needs the plan's
   * allowResearchMode unlock and the RESEARCH_USE permission (403 otherwise); AUTO on a plan without research
   * becomes NONE, because it is not a request for it. Never reserves or charges anything.
   */
  async gateResearch(userId: string, mode: ResearchMode): Promise<ResearchMode> {
    if (mode === ResearchMode.NONE) return mode;
    if (mode === ResearchMode.AUTO) {
      return (await this.accessControl.hasResearchAccess(userId)) ? mode : ResearchMode.NONE;
    }
    await this.accessControl.assertCanSendMessage(userId, { requireFeature: 'allowResearchMode' });
    await this.accessControl.assertResearchAccess(userId);
    return mode;
  }

  async releaseStart(userId: string, requestId: string): Promise<void> {
    const response = await this.requestAdmission('/release', { userId, requestId });
    if (!response.ok) throw this.unavailable();
  }

  private requestAdmission(
    suffix: string,
    body: Readonly<Record<string, string | number>>,
    headers: Readonly<Record<string, string>> = {},
  ): Promise<HttpResponse<unknown>> {
    return httpRequest<unknown>({
      url: `${AppConfig.get().AUTH_SERVICE_URL}${RUNTIME_V2_ADMISSION_PATH}${suffix}`,
      method: 'POST',
      headers: { ...headers, Authorization: buildInterServiceAuthHeader() },
      body,
      timeoutMs: RUNTIME_V2_ADMISSION_TIMEOUT_MS,
    }).catch(() => {
      throw this.unavailable();
    });
  }

  private throwAdmissionError(status: number, data: unknown): never {
    const refusal = runtimeV2AdmissionRefusalSchema.safeParse(data);
    const code = refusal.success ? refusal.data.code : undefined;
    const passThrough = code === undefined ? undefined : RUNTIME_V2_ADMISSION_PASSTHROUGH.get(code);
    if (code !== undefined && passThrough?.status === status) {
      throw new BusinessException(passThrough.message, code, passThrough.status);
    }
    if (status === HttpStatus.FORBIDDEN) {
      throw new BusinessException(
        'Runtime permission or model access is denied',
        'RUNTIME_ADMISSION_DENIED',
        HttpStatus.FORBIDDEN,
      );
    }
    if (status === HttpStatus.CONFLICT) {
      throw new BusinessException(
        'Runtime admission conflicts with an earlier request',
        'RUNTIME_ADMISSION_CONFLICT',
        HttpStatus.CONFLICT,
      );
    }
    if (status === HttpStatus.TOO_MANY_REQUESTS) {
      throw new BusinessException(
        'Runtime token quota is exhausted',
        'RUNTIME_QUOTA_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    throw this.unavailable();
  }

  private unavailable(): BusinessException {
    return new BusinessException(
      'Runtime admission is temporarily unavailable',
      'RUNTIME_ADMISSION_UNAVAILABLE',
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
