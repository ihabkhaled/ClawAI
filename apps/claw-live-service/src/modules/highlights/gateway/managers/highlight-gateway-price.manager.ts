import { Inject, Injectable } from '@nestjs/common';
import { HighlightAspect } from '@claw/shared-types';

import { HighlightChargeKind } from '../../../../generated/prisma';
import {
  highlightBlockMinutes,
  planHighlightBlocks,
} from '../../analysis/utilities/highlight-observe-plan.utility';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type { HighlightFixedCharge } from '../../contracts/types/highlight-charge.types';
import {
  highlightAnalysisChargeKey,
  highlightRenderChargeKey,
} from '../../contracts/utilities/highlight-charge-key.utility';
import { HIGHLIGHT_RENDER_VERSION } from '../../render/constants/highlight-render.constants';
import {
  HIGHLIGHT_GATEWAY_ANALYSIS_KEY_PATTERN,
  HIGHLIGHT_GATEWAY_RENDER_KEY_PATTERN,
} from '../constants/highlight-gateway.constants';
import { HighlightGatewayRepository } from '../repositories/highlight-gateway.repository';
import type {
  HighlightGatewayJob,
  HighlightGatewayPricedUnit,
} from '../types/highlight-gateway-record.types';
import { highlightScopeRefusal } from '../utilities/highlight-gateway-refusal.utility';

/**
 * Turns a charge key into the charge, from the job row and the job's pinned policy version alone.
 * The caller names no amount: an analysis key must be exactly one of the blocks this source has, and
 * a render key must name a rendition of one of this job's clips, no more of them than the job asked
 * for. The surface is HIGHLIGHT_STUDIO, set by billing.
 */
@Injectable()
export class HighlightGatewayPriceManager {
  constructor(
    private readonly repository: HighlightGatewayRepository,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
  ) {}

  charge(
    job: HighlightGatewayJob,
    kind: HighlightChargeKind,
    idempotencyKey: string,
  ): Promise<HighlightFixedCharge> {
    return kind === HighlightChargeKind.ANALYSIS
      ? this.analysis(job, idempotencyKey)
      : this.render(job, idempotencyKey);
  }

  private async analysis(
    job: HighlightGatewayJob,
    idempotencyKey: string,
  ): Promise<HighlightFixedCharge> {
    const groups = HIGHLIGHT_GATEWAY_ANALYSIS_KEY_PATTERN.exec(idempotencyKey)?.groups;
    const block = planHighlightBlocks(job.durationMs).find(
      (candidate) =>
        String(candidate.startSec) === groups?.['start'] &&
        String(candidate.endSec) === groups['end'],
    );
    const isOwnBlock =
      block !== undefined &&
      highlightAnalysisChargeKey(job.id, block.startSec, block.endSec) === idempotencyKey;
    if (!isOwnBlock) throw highlightScopeRefusal('not an analysis block of this job');
    const minutes = highlightBlockMinutes(block);
    const plan = await this.planOf(job);
    return this.shape(job, idempotencyKey, {
      kind: HighlightChargeKind.ANALYSIS,
      units: minutes,
      amountMicroUsd: BigInt(minutes) * BigInt(plan.priceMicroUsdPerSourceMinute),
    });
  }

  private async render(
    job: HighlightGatewayJob,
    idempotencyKey: string,
  ): Promise<HighlightFixedCharge> {
    const renditionId =
      HIGHLIGHT_GATEWAY_RENDER_KEY_PATTERN.exec(idempotencyKey)?.groups?.['renditionId'];
    if (
      renditionId === undefined ||
      highlightRenderChargeKey(renditionId, HIGHLIGHT_RENDER_VERSION) !== idempotencyKey
    ) {
      throw highlightScopeRefusal('not a render key');
    }
    const rendition = await this.repository.findRendition(renditionId);
    if (rendition?.clip.jobId !== job.id || rendition.renderVersion !== HIGHLIGHT_RENDER_VERSION) {
      throw highlightScopeRefusal('not a rendition of this job');
    }
    const isBoth = String(job.aspect) === HighlightAspect.BOTH.toString();
    if (!isBoth && String(job.aspect) !== String(rendition.aspect)) {
      throw highlightScopeRefusal('a shape this job did not ask for');
    }
    const others = await this.repository.countOtherRenderCharges(job.id, idempotencyKey);
    if (others >= job.clipCount * (isBoth ? 2 : 1)) {
      throw highlightScopeRefusal('more renditions than this job asked for');
    }
    const plan = await this.planOf(job);
    return this.shape(job, idempotencyKey, {
      kind: HighlightChargeKind.RENDER,
      units: 1,
      amountMicroUsd: BigInt(plan.priceMicroUsdPerRendition),
    });
  }

  private async planOf(
    job: HighlightGatewayJob,
  ): Promise<ReturnType<HighlightPolicyPort['planPolicy']>> {
    const { config } = await this.policy.byVersion(job.policyVersion);
    return this.policy.planPolicy(config, job.planSlug);
  }

  private shape(
    job: HighlightGatewayJob,
    idempotencyKey: string,
    priced: HighlightGatewayPricedUnit,
  ): HighlightFixedCharge {
    return {
      ...priced,
      idempotencyKey,
      jobId: job.id,
      userId: job.userId,
      policyVersion: job.policyVersion,
      // The worker aborts with its own call; nothing here is cancelled half way.
      signal: new AbortController().signal,
    };
  }
}
