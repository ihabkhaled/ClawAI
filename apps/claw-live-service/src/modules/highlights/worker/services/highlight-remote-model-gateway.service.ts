import { Injectable } from '@nestjs/common';
import { HighlightErrorCode, type HighlightModelAdmissionView } from '@claw/shared-types';
import type { z } from 'zod';

import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { ModelGatewayPort } from '../../contracts/ports/highlight-model-gateway.port';
import type {
  HighlightModelRequest,
  HighlightModelResult,
  HighlightPickedModelRequest,
  HighlightPlatformModelRequest,
} from '../../contracts/types/highlight-model.types';
import {
  HIGHLIGHT_GATEWAY_PATHS,
  HIGHLIGHT_GATEWAY_PICKED_TIMEOUT_MS,
  HIGHLIGHT_GATEWAY_PLATFORM_TIMEOUT_MS,
} from '../../gateway/constants/highlight-gateway.constants';
import { HIGHLIGHT_PLATFORM_OPERATIONS } from '../../gateway/constants/highlight-gateway-operations.constants';
import { highlightGatewayModelReplySchema } from '../../gateway/schemas/highlight-gateway-reply.schema';
import type { HighlightGatewayModelReply } from '../../gateway/types/highlight-gateway.types';
import {
  highlightInvalidReply,
  highlightTransient,
} from '../../models/utilities/highlight-call-failure.utility';
import { assertHighlightModelRequest } from '../../models/utilities/highlight-model-request.utility';
import { HighlightGatewayClient } from '../clients/highlight-gateway.client';
import { HighlightGatewayUnavailableError } from '../errors/highlight-gateway-unavailable.error';
import { HighlightWorkerLeaseService } from './highlight-worker-lease.service';

/**
 * ModelGatewayPort in the highlight worker. The API makes every call: it holds the provider keys,
 * the picks, the prices and the spend rows. The worker sends which call it is and the user prompt
 * with its pictures, and checks the reply against the stage's own schema again. A lost answer is a
 * transient failure; the retried unit gets the recorded answer, never a second paid call.
 */
@Injectable()
export class HighlightRemoteModelGatewayService implements ModelGatewayPort {
  constructor(
    private readonly gateway: HighlightGatewayClient,
    private readonly leases: HighlightWorkerLeaseService,
  ) {}

  invokePlatform<TReply>(
    request: HighlightPlatformModelRequest<TReply>,
  ): Promise<HighlightModelResult<TReply>> {
    assertHighlightModelRequest(request);
    const operation = Object.entries(HIGHLIGHT_PLATFORM_OPERATIONS).find(
      ([, spec]) => spec.system === request.prompt.system && spec.stage === request.stage,
    )?.[0];
    return operation === undefined
      ? Promise.reject(new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE))
      : this.send(
          HIGHLIGHT_GATEWAY_PATHS.platformModel,
          { ...this.shared(request), operation },
          request,
          HIGHLIGHT_GATEWAY_PLATFORM_TIMEOUT_MS,
        );
  }

  invokePicked<TReply>(
    request: HighlightPickedModelRequest<TReply>,
  ): Promise<HighlightModelResult<TReply>> {
    assertHighlightModelRequest(request);
    return this.send(
      HIGHLIGHT_GATEWAY_PATHS.pickedModel,
      { ...this.shared(request), stage: request.stage, position: request.position },
      request,
      HIGHLIGHT_GATEWAY_PICKED_TIMEOUT_MS,
    );
  }

  /** Admission is part of creating a job, which only the API does. */
  admitPicks(): Promise<HighlightModelAdmissionView[]> {
    return Promise.reject(new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE));
  }

  private shared<TReply>(request: HighlightModelRequest<TReply>): Record<string, unknown> {
    return {
      lease: this.leases.required(request.jobId),
      requestId: request.requestId,
      userPrompt: request.prompt.user,
      images: request.images,
      maxOutputTokens: request.maxOutputTokens,
    };
  }

  private async send<TReply>(
    path: string,
    body: unknown,
    request: HighlightModelRequest<TReply>,
    timeoutMs: number,
  ): Promise<HighlightModelResult<TReply>> {
    if (request.signal.aborted) return highlightTransient();
    try {
      const reply = await this.gateway.call(path, body, highlightGatewayModelReplySchema, {
        timeoutMs,
        signal: request.signal,
      });
      return this.result(reply, request.schema);
    } catch (error: unknown) {
      if (error instanceof HighlightGatewayUnavailableError) return highlightTransient();
      throw error;
    }
  }

  private result<TReply>(
    reply: HighlightGatewayModelReply,
    schema: z.ZodType<TReply>,
  ): HighlightModelResult<TReply> {
    if (reply.kind !== HighlightModelResultKind.OK) return reply;
    const parsed = schema.safeParse(reply.value);
    if (!parsed.success) return highlightInvalidReply();
    return {
      ...reply,
      value: parsed.data,
      costMicroUsd: reply.costMicroUsd === null ? null : BigInt(reply.costMicroUsd),
      chargedMicroUsd: BigInt(reply.chargedMicroUsd),
    };
  }
}
