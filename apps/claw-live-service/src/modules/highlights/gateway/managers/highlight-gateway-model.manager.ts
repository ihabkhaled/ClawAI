import { Inject, Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode, HighlightStage, Locale } from '@claw/shared-types';
import type { z } from 'zod';

import {
  HIGHLIGHT_MODEL_GATEWAY_PORT,
  HIGHLIGHT_POLICY_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import type { ModelGatewayPort } from '../../contracts/ports/highlight-model-gateway.port';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import { HIGHLIGHT_COPY_LEAD_POSITION } from '../../copy/constants/highlight-copy.constants';
import { highlightCopyReplySchema } from '../../copy/utilities/highlight-copy-reply.utility';
import { asEnum } from '../../engine/utilities/highlight-stored-enum.utility';
import { highlightJudgeInputSchema } from '../../selection/schemas/highlight-selection-unit.schema';
import { highlightJudgeReplySchema } from '../../selection/utilities/highlight-judge-reply.utility';
import { HighlightKeyedQueueService } from '../../shared/services/highlight-keyed-queue.service';
import {
  HIGHLIGHT_GATEWAY_PLATFORM_CALLS_BASE,
  HIGHLIGHT_GATEWAY_PLATFORM_CALLS_PER_CLIP,
  HIGHLIGHT_GATEWAY_PLATFORM_CALLS_PER_MINUTE,
} from '../constants/highlight-gateway.constants';
import {
  HIGHLIGHT_PICKED_OPERATIONS,
  HIGHLIGHT_PLATFORM_OPERATIONS,
} from '../constants/highlight-gateway-operations.constants';
import { HighlightGatewayRepository } from '../repositories/highlight-gateway.repository';
import type { HighlightGatewayJob } from '../types/highlight-gateway-record.types';
import type {
  HighlightGatewayModelReply,
  HighlightGatewayPickedCall,
  HighlightGatewayPlatformCall,
} from '../types/highlight-gateway.types';
import { toHighlightGatewayModelReply } from '../utilities/highlight-gateway-model-wire.utility';
import { highlightScopeRefusal } from '../utilities/highlight-gateway-refusal.utility';
import { HighlightGatewayLeaseManager } from './highlight-gateway-lease.manager';
import { HighlightGatewayRequestIdManager } from './highlight-gateway-request-id.manager';

/**
 * Model calls on the worker's behalf. The user, the model of a pick, the system prompt, the reply
 * schema, the policy chain, the surface and the spend check all come from the API; the worker sends
 * the job's lease, which call it is and the user prompt with its pictures. A request id already in
 * flight is joined, and an answered one is replayed by the model gateway, so a lost response never
 * pays twice.
 */
@Injectable()
export class HighlightGatewayModelManager {
  private readonly logger = new Logger(HighlightGatewayModelManager.name);

  constructor(
    private readonly leases: HighlightGatewayLeaseManager,
    private readonly repository: HighlightGatewayRepository,
    private readonly requestIds: HighlightGatewayRequestIdManager,
    private readonly inFlight: HighlightKeyedQueueService,
    @Inject(HIGHLIGHT_MODEL_GATEWAY_PORT) private readonly models: ModelGatewayPort,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
  ) {}

  async platform(
    body: HighlightGatewayPlatformCall,
    signal: AbortSignal,
  ): Promise<HighlightGatewayModelReply> {
    const job = await this.leases.runningJob(body.lease);
    const spec = HIGHLIGHT_PLATFORM_OPERATIONS[body.operation];
    if (body.images.length > spec.maxImages || body.maxOutputTokens > spec.maxOutputTokens) {
      throw highlightScopeRefusal('the call is larger than this operation');
    }
    const known = await this.requestIds.isPlatform(job.id, body.operation, body.requestId);
    if (!known) throw highlightScopeRefusal('the request id names nothing of this job');
    if (await this.platformCallsSpent(job)) {
      this.logger.error(`the job used its platform call ceiling jobId=${job.id}`);
      return {
        kind: HighlightModelResultKind.TRANSIENT,
        errorCode: HighlightErrorCode.HIGHLIGHT_CAPACITY,
      };
    }
    const { config } = await this.policy.byVersion(job.policyVersion);
    const result = await this.inFlight.join(`platform:${body.requestId}`, () =>
      this.models.invokePlatform({
        requestId: body.requestId,
        jobId: job.id,
        userId: job.userId,
        stage: spec.stage,
        chain: spec.chain,
        policy: config,
        prompt: { system: spec.system, user: body.userPrompt },
        images: body.images,
        schema: spec.schema,
        maxOutputTokens: body.maxOutputTokens,
        signal,
      }),
    );
    return toHighlightGatewayModelReply(result);
  }

  async picked(
    body: HighlightGatewayPickedCall,
    signal: AbortSignal,
  ): Promise<HighlightGatewayModelReply> {
    const job = await this.leases.runningJob(body.lease);
    const spec = HIGHLIGHT_PICKED_OPERATIONS[body.stage];
    const isTooLarge =
      body.userPrompt.length > spec.maxPromptChars ||
      body.images.length > spec.maxImages ||
      body.maxOutputTokens > spec.maxOutputTokens;
    if (isTooLarge) throw highlightScopeRefusal('the call is larger than the approved call plan');
    const pick = job.models.find((model) => model.position === body.position);
    if (pick === undefined) throw highlightScopeRefusal('not one of the picks of this job');
    const schema = await this.replySchema(job, body);
    const result = await this.inFlight.join(`picked:${body.requestId}`, () =>
      this.models.invokePicked({
        requestId: body.requestId,
        jobId: job.id,
        userId: job.userId,
        stage: body.stage,
        position: pick.position,
        provider: pick.provider,
        model: pick.model,
        prompt: { system: spec.system, user: body.userPrompt },
        images: body.images,
        schema,
        maxOutputTokens: body.maxOutputTokens,
        signal,
      }),
    );
    return toHighlightGatewayModelReply(result);
  }

  /**
   * The request id must be the one this job's unit and pick have (so it is also the charge key's
   * shape), and the reply schema is built from that unit.
   */
  private async replySchema(
    job: HighlightGatewayJob,
    body: HighlightGatewayPickedCall,
  ): Promise<z.ZodType<unknown>> {
    const unitKey = this.requestIds.pickedUnitKey(job.id, body.position, body.requestId);
    const unit =
      unitKey === null ? null : await this.repository.findWorkUnit(job.id, body.stage, unitKey);
    if (unit === null) throw highlightScopeRefusal('the request id names no unit of this job');
    if (body.stage === HighlightStage.COPY) {
      if (body.position !== HIGHLIGHT_COPY_LEAD_POSITION) {
        throw highlightScopeRefusal('only the lead pick writes copy');
      }
      return highlightCopyReplySchema(
        asEnum(Locale, job.outputLanguage),
        Boolean(job.styleInstructions),
      );
    }
    const input = highlightJudgeInputSchema.safeParse(unit.input);
    if (!input.success || input.data.position !== body.position) {
      throw highlightScopeRefusal('that unit belongs to another pick');
    }
    return highlightJudgeReplySchema(input.data.candidateKeys);
  }

  /** Platform calls are the platform's money: a job cannot make more of them than it could need. */
  private async platformCallsSpent(job: HighlightGatewayJob): Promise<boolean> {
    const ceiling =
      HIGHLIGHT_GATEWAY_PLATFORM_CALLS_BASE +
      Math.ceil(job.durationMs / 60_000) * HIGHLIGHT_GATEWAY_PLATFORM_CALLS_PER_MINUTE +
      job.clipCount * HIGHLIGHT_GATEWAY_PLATFORM_CALLS_PER_CLIP;
    return (await this.repository.countPlatformModelCalls(job.id)) >= ceiling;
  }
}
