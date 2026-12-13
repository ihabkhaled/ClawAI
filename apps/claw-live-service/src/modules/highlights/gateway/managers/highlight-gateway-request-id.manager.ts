import { Injectable } from '@nestjs/common';

import { HighlightStage } from '../../../../generated/prisma';
import { highlightModelRequestId } from '../../contracts/utilities/highlight-charge-key.utility';
import { HIGHLIGHT_MODEL_REQUEST_KEY_PREFIX } from '../../contracts/constants/highlight-charge-key.constants';
import {
  HIGHLIGHT_GATEWAY_BATCH_SUFFIX_PATTERN,
  HIGHLIGHT_GATEWAY_CAPTION_SUFFIX_PATTERN,
  HIGHLIGHT_GATEWAY_CLIP_RESEARCH_UNIT_PATTERN,
  HIGHLIGHT_GATEWAY_UNIT_KEY_PATTERN,
} from '../constants/highlight-gateway.constants';
import { HIGHLIGHT_PLATFORM_OPERATIONS } from '../constants/highlight-gateway-operations.constants';
import { HighlightPlatformOperation } from '../enums/highlight-platform-operation.enum';
import { HighlightGatewayRepository } from '../repositories/highlight-gateway.repository';
import type { HighlightPlatformOperationSpec } from '../types/highlight-gateway.types';

/**
 * A model request id must name something this job really has, in the shape the stage builds it. The
 * id is the idempotency key of the call, so it is also what stops a second payment.
 */
@Injectable()
export class HighlightGatewayRequestIdManager {
  constructor(private readonly repository: HighlightGatewayRepository) {}

  /** `hlp:<job>:<unit>#<batch>`, `hlp:<job>:<unit>` (the unit of the operation's own stage: RESEARCH, or COPY's
   * `research:<rank>`) `hlc:<clip>:<attempt>:<offset>` (caption translation) or `hlk:<clip>:<attempt>:<offset>` (correction). */
  async isPlatform(
    jobId: string,
    operation: HighlightPlatformOperation,
    requestId: string,
  ): Promise<boolean> {
    const { requestPrefix, stage } = this.specOf(operation);
    if (
      operation === HighlightPlatformOperation.CAPTION_TRANSLATION ||
      operation === HighlightPlatformOperation.CAPTION_CORRECTION
    ) {
      return this.isCaption(jobId, requestPrefix, requestId);
    }
    const head = `${requestPrefix}:${jobId}:`;
    if (!requestId.startsWith(head)) return false;
    const rest = requestId.slice(head.length);
    if (operation === HighlightPlatformOperation.OBSERVE) return this.isObserveBatch(jobId, rest);
    // One clip's research names its own COPY unit, never a clip's copy unit or another stage's.
    if (
      operation === HighlightPlatformOperation.COPY_CLIP_RESEARCH &&
      !HIGHLIGHT_GATEWAY_CLIP_RESEARCH_UNIT_PATTERN.test(rest)
    ) {
      return false;
    }
    return this.hasUnit(jobId, stage, rest);
  }

  private async isObserveBatch(jobId: string, rest: string): Promise<boolean> {
    const [unitKey, batch, ...extra] = rest.split('#');
    return (
      extra.length === 0 &&
      batch !== undefined &&
      HIGHLIGHT_GATEWAY_BATCH_SUFFIX_PATTERN.test(batch) &&
      this.hasUnit(jobId, HighlightStage.OBSERVE, unitKey ?? '')
    );
  }

  /** The unit key of a picked call's `hlm:<job>:<unit>:<position>`, or null for any other shape. */
  pickedUnitKey(jobId: string, position: number, requestId: string): string | null {
    const head = `${HIGHLIGHT_MODEL_REQUEST_KEY_PREFIX}:${jobId}:`;
    const unitKey = requestId.slice(head.length, requestId.lastIndexOf(':'));
    return HIGHLIGHT_GATEWAY_UNIT_KEY_PATTERN.test(unitKey) &&
      highlightModelRequestId(jobId, unitKey, position) === requestId
      ? unitKey
      : null;
  }

  private specOf(operation: HighlightPlatformOperation): HighlightPlatformOperationSpec {
    return new Map(Object.entries(HIGHLIGHT_PLATFORM_OPERATIONS)).get(
      operation,
    ) as HighlightPlatformOperationSpec;
  }

  private async isCaption(jobId: string, prefix: string, requestId: string): Promise<boolean> {
    const [head, clipId, ...rest] = requestId.split(':');
    return (
      head === prefix &&
      clipId !== undefined &&
      HIGHLIGHT_GATEWAY_CAPTION_SUFFIX_PATTERN.test(rest.join(':')) &&
      this.repository.hasClip(jobId, clipId)
    );
  }

  private async hasUnit(jobId: string, stage: HighlightStage, unitKey: string): Promise<boolean> {
    return (
      HIGHLIGHT_GATEWAY_UNIT_KEY_PATTERN.test(unitKey) &&
      (await this.repository.findWorkUnit(jobId, stage, unitKey)) !== null
    );
  }
}
