import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { Public } from '@claw/shared-auth';
import type { Response } from 'express';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import type { HighlightTranscriptionOutcome } from '../../analysis/types/highlight-analysis.types';
import type { HighlightSplitOpen } from '../../contracts/types/highlight-split-charge.types';
import type { HighlightResearchNoteInput } from '../../contracts/types/highlight-research.types';
import {
  HIGHLIGHT_GATEWAY_CONTROLLER_PATH,
  HIGHLIGHT_GATEWAY_PATHS,
} from '../constants/highlight-gateway.constants';
import { HighlightGatewayErrorFilter } from '../filters/highlight-gateway-error.filter';
import { HighlightWorkerTokenGuard } from '../guards/highlight-worker-token.guard';
import { HighlightGatewayChargeManager } from '../managers/highlight-gateway-charge.manager';
import { HighlightGatewayEventManager } from '../managers/highlight-gateway-event.manager';
import { HighlightGatewayLeaseManager } from '../managers/highlight-gateway-lease.manager';
import { HighlightGatewayModelManager } from '../managers/highlight-gateway-model.manager';
import { HighlightGatewaySourceFetchManager } from '../managers/highlight-gateway-source-fetch.manager';
import { HighlightGatewaySourceManager } from '../managers/highlight-gateway-source.manager';
import {
  highlightGatewayChargeAbortSchema,
  highlightGatewayChargeCommitSchema,
  highlightGatewayChargeOpenSchema,
  highlightGatewayEventDiscardSchema,
  highlightGatewayEventPublishSchema,
  highlightGatewayPickedSchema,
  highlightGatewayPingSchema,
  highlightGatewayPlatformSchema,
  highlightGatewayResearchSchema,
  highlightGatewaySourceLinkSchema,
  highlightGatewaySourceReadySchema,
  highlightGatewaySpeechSchema,
} from '../schemas/highlight-gateway-request.schema';
import type { HighlightGatewayCommitReply } from '../types/highlight-gateway-record.types';
import type {
  HighlightGatewayChargeAbort,
  HighlightGatewayChargeCommit,
  HighlightGatewayChargeOpen,
  HighlightGatewayEventDiscard,
  HighlightGatewayEventPublish,
  HighlightGatewayModelReply,
  HighlightGatewayPickedCall,
  HighlightGatewayPlatformCall,
  HighlightGatewayResearch,
  HighlightGatewaySourceLink,
  HighlightGatewaySourceLinkReply,
  HighlightGatewaySourceReady,
  HighlightGatewaySourceReadyReply,
  HighlightGatewaySpeech,
} from '../types/highlight-gateway.types';
import {
  highlightReplyDelivery,
  highlightWorkerCallSignal,
} from '../utilities/highlight-gateway-signal.utility';

/**
 * The highlight worker's only way to anything that needs a key or moves money (ADR-237).
 * `@Public()` lifts the user JWT; the class guard asks for HIGHLIGHT_WORKER_TOKEN. Mounted by the
 * API (and `all`) root module only, and nginx never routes `/api/v1/internal/`.
 */
@Public()
@Controller(HIGHLIGHT_GATEWAY_CONTROLLER_PATH)
@UseGuards(HighlightWorkerTokenGuard)
@UseFilters(HighlightGatewayErrorFilter)
export class HighlightWorkerGatewayController {
  constructor(
    private readonly leases: HighlightGatewayLeaseManager,
    private readonly charges: HighlightGatewayChargeManager,
    private readonly models: HighlightGatewayModelManager,
    private readonly sources: HighlightGatewaySourceManager,
    private readonly sourceFetch: HighlightGatewaySourceFetchManager,
    private readonly events: HighlightGatewayEventManager,
  ) {}

  @Post(HIGHLIGHT_GATEWAY_PATHS.ping)
  @HttpCode(HttpStatus.OK)
  ping(@Body(new ZodValidationPipe(highlightGatewayPingSchema)) _body: object): { ok: true } {
    return { ok: true };
  }

  @Post(HIGHLIGHT_GATEWAY_PATHS.chargeOpen)
  @HttpCode(HttpStatus.OK)
  openCharge(
    @Body(new ZodValidationPipe(highlightGatewayChargeOpenSchema)) body: HighlightGatewayChargeOpen,
  ): Promise<HighlightSplitOpen> {
    return this.charges.open(body);
  }

  @Post(HIGHLIGHT_GATEWAY_PATHS.chargeCommit)
  @HttpCode(HttpStatus.OK)
  commitCharge(
    @Body(new ZodValidationPipe(highlightGatewayChargeCommitSchema))
    body: HighlightGatewayChargeCommit,
  ): Promise<HighlightGatewayCommitReply> {
    return this.charges.commit(body);
  }

  @Post(HIGHLIGHT_GATEWAY_PATHS.chargeAbort)
  @HttpCode(HttpStatus.OK)
  abortCharge(
    @Body(new ZodValidationPipe(highlightGatewayChargeAbortSchema))
    body: HighlightGatewayChargeAbort,
  ): Promise<{ ok: true }> {
    return this.charges.abort(body);
  }

  @Post(HIGHLIGHT_GATEWAY_PATHS.platformModel)
  @HttpCode(HttpStatus.OK)
  platformModel(
    @Body(new ZodValidationPipe(highlightGatewayPlatformSchema)) body: HighlightGatewayPlatformCall,
    @Res({ passthrough: true }) response: Response,
  ): Promise<HighlightGatewayModelReply> {
    return this.models.platform(
      body,
      highlightWorkerCallSignal(response, () => this.leases.isStopping(body.lease.jobId)),
    );
  }

  @Post(HIGHLIGHT_GATEWAY_PATHS.pickedModel)
  @HttpCode(HttpStatus.OK)
  pickedModel(
    @Body(new ZodValidationPipe(highlightGatewayPickedSchema)) body: HighlightGatewayPickedCall,
    @Res({ passthrough: true }) response: Response,
  ): Promise<HighlightGatewayModelReply> {
    return this.models.picked(
      body,
      highlightWorkerCallSignal(response, () => this.leases.isStopping(body.lease.jobId)),
    );
  }

  @Post(HIGHLIGHT_GATEWAY_PATHS.research)
  @HttpCode(HttpStatus.OK)
  research(
    @Body(new ZodValidationPipe(highlightGatewayResearchSchema)) body: HighlightGatewayResearch,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ notes: HighlightResearchNoteInput[] }> {
    return this.sources.search(
      body,
      highlightWorkerCallSignal(response, () => this.leases.isStopping(body.lease.jobId)),
    );
  }

  @Post(HIGHLIGHT_GATEWAY_PATHS.speech)
  @HttpCode(HttpStatus.OK)
  speech(
    @Body(new ZodValidationPipe(highlightGatewaySpeechSchema)) body: HighlightGatewaySpeech,
    @Res({ passthrough: true }) response: Response,
  ): Promise<HighlightTranscriptionOutcome> {
    const delivery = highlightReplyDelivery(response);
    return body.clip === undefined
      ? this.sources.transcribe(body, delivery)
      : this.sources.transcribeClip(body, delivery);
  }

  @Post(HIGHLIGHT_GATEWAY_PATHS.sourceFetchReady)
  @HttpCode(HttpStatus.OK)
  sourceFetchReady(
    @Body(new ZodValidationPipe(highlightGatewaySourceReadySchema))
    body: HighlightGatewaySourceReady,
  ): Promise<HighlightGatewaySourceReadyReply> {
    return this.sourceFetch.ready(body);
  }

  @Post(HIGHLIGHT_GATEWAY_PATHS.sourceLink)
  @HttpCode(HttpStatus.OK)
  sourceLink(
    @Body(new ZodValidationPipe(highlightGatewaySourceLinkSchema)) body: HighlightGatewaySourceLink,
    @Res({ passthrough: true }) response: Response,
  ): Promise<HighlightGatewaySourceLinkReply> {
    return this.sourceFetch.link(
      body,
      highlightWorkerCallSignal(response, () => this.leases.isStopping(body.lease.jobId)),
    );
  }

  @Post(HIGHLIGHT_GATEWAY_PATHS.eventPublish)
  @HttpCode(HttpStatus.OK)
  publishEvent(
    @Body(new ZodValidationPipe(highlightGatewayEventPublishSchema))
    body: HighlightGatewayEventPublish,
  ): Promise<{ ok: true }> {
    return this.events.publish(body);
  }

  @Post(HIGHLIGHT_GATEWAY_PATHS.eventDiscard)
  @HttpCode(HttpStatus.OK)
  discardEvents(
    @Body(new ZodValidationPipe(highlightGatewayEventDiscardSchema))
    body: HighlightGatewayEventDiscard,
  ): Promise<{ ok: true }> {
    return this.events.discard(body);
  }
}
