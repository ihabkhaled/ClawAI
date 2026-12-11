import { Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode, HighlightStage } from '@claw/shared-types';

import { HIGHLIGHT_MODEL_MAX_IMAGE_BYTES } from '../../contracts/constants/highlight-limits.constants';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightPlatformChain } from '../../contracts/enums/highlight-platform-chain.enum';
import { HighlightProviderRefusedError } from '../../contracts/errors/highlight-provider-refused.error';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type {
  HighlightModelImage,
  HighlightModelResult,
} from '../../contracts/types/highlight-model.types';
import { cleanHighlightText } from '../../research/utilities/highlight-untrusted-text.utility';
import {
  HIGHLIGHT_JPEG_MAGIC_HEX,
  HIGHLIGHT_OBSERVE_ATTEMPTS,
  HIGHLIGHT_OBSERVE_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_OBSERVE_MIN_COVERAGE,
  HIGHLIGHT_OBSERVE_REQUEST_CONCURRENCY,
  HIGHLIGHT_OBSERVE_REQUEST_PREFIX,
  HIGHLIGHT_OBSERVE_SUMMARY_MAX_CHARS,
} from '../constants/highlight-analysis.constants';
import { HIGHLIGHT_OBSERVE_SYSTEM_PROMPT } from '../constants/highlight-observe-prompt.constants';
import { HighlightAnalysisFilesAdapter } from '../adapters/highlight-analysis-files.adapter';
import { highlightObserveReplySchema } from '../schemas/highlight-observe-reply.schema';
import { HighlightAnalysisPortsService } from '../services/highlight-analysis-ports.service';
import type {
  HighlightObservationRow,
  HighlightObserveReply,
  HighlightObserveUnitResult,
  HighlightReadableSheet,
  HighlightSheetCall,
  HighlightViewRequest,
} from '../types/highlight-analysis.types';
import {
  batchHighlightSheets,
  highlightCoveredMs,
} from '../utilities/highlight-observe-plan.utility';
import {
  buildHighlightObservePrompt,
  highlightBatchRange,
} from '../utilities/highlight-observe-prompt.utility';
import { toHighlightObservationEvents } from '../utilities/highlight-observe-reply.utility';

/**
 * Shows a block's sweep sheets to the platform's vision chain, at most 8 a request. Frames and the
 * text visible in them are untrusted: a reply is only a summary and bounded, cleaned events.
 */
@Injectable()
export class HighlightSheetViewerManager {
  private readonly logger = new Logger(HighlightSheetViewerManager.name);

  constructor(
    private readonly ports: HighlightAnalysisPortsService,
    private readonly files: HighlightAnalysisFilesAdapter,
  ) {}

  /**
   * One row per answered request. Throws when too few sheets were viewed, so the block is not
   * charged and the unit is retried. A refused key or no credit throws
   * HighlightProviderRefusedError and no further request is started.
   */
  async view(request: HighlightViewRequest): Promise<HighlightObserveUnitResult> {
    const batches = batchHighlightSheets(request.sheets);
    const viewing: HighlightObserveUnitResult = {
      rows: [],
      sheetsTotal: request.sheets.length,
      sheetsViewed: 0,
      coveredMs: 0,
    };
    const seen: HighlightReadableSheet[] = [];
    let failure = HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE;
    let next = 0;
    let refused = false;
    const worker = async (): Promise<void> => {
      while (next < batches.length && !refused && !request.signal.aborted) {
        const index = next;
        next += 1;
        const batch = batches.at(index) ?? [];
        const answered = await this.ask(request, batch, index);
        if (answered === null) {
          refused = true;
        } else if (typeof answered === 'string') {
          failure = answered;
        } else {
          viewing.rows.push(answered);
          viewing.sheetsViewed += batch.length;
          seen.push(...batch);
        }
      }
    };
    await Promise.all(
      Array.from({ length: HIGHLIGHT_OBSERVE_REQUEST_CONCURRENCY }, async () => worker()),
    );
    const needed = Math.ceil(viewing.sheetsTotal * HIGHLIGHT_OBSERVE_MIN_COVERAGE);
    if (viewing.sheetsViewed < Math.max(1, needed)) {
      this.logger.warn(
        `too few sheets viewed jobId=${request.ctx.job.id} unit=${request.unitKey} viewed=${String(viewing.sheetsViewed)}/${String(viewing.sheetsTotal)}`,
      );
      throw refused ? new HighlightProviderRefusedError() : new HighlightError(failure);
    }
    viewing.rows.sort((first, second) => first.startMs - second.startMs);
    // Sheet by sheet, not request by request: a request may span a part nobody scanned.
    viewing.coveredMs = Math.round(highlightCoveredMs(seen));
    return viewing;
  }

  /**
   * The row of one request, or the code it failed with. A second attempt is the repair. Null when
   * every model of the chain refused the key or has no credit: that is not asked again.
   */
  private async ask(
    request: HighlightViewRequest,
    batch: readonly HighlightReadableSheet[],
    index: number,
  ): Promise<HighlightObservationRow | HighlightErrorCode | null> {
    const images = await this.read(batch);
    if (images === null) return HighlightErrorCode.HIGHLIGHT_ASSET_MISSING;
    const call = { rowKey: `${request.unitKey}#${String(index)}`, batch, images };
    let failure = HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE;
    for (let attempt = 0; attempt < HIGHLIGHT_OBSERVE_ATTEMPTS; attempt += 1) {
      if (request.signal.aborted) break;
      const result = await this.invoke(request, call);
      if (result.kind === HighlightModelResultKind.OK) return this.row(call, result);
      if (result.kind === HighlightModelResultKind.PAUSED) continue;
      if (result.isProviderRefused === true) return null;
      failure = result.errorCode;
    }
    return failure;
  }

  private row(
    call: HighlightSheetCall,
    reply: { provider: string; model: string; value: HighlightObserveReply },
  ): HighlightObservationRow {
    const range = highlightBatchRange(call.batch);
    return {
      unitKey: call.rowKey,
      modelKey: `${reply.provider}:${reply.model}`,
      startMs: range.startMs,
      endMs: range.endMs,
      summary: cleanHighlightText(reply.value.summary, HIGHLIGHT_OBSERVE_SUMMARY_MAX_CHARS),
      events: toHighlightObservationEvents(reply.value.events, range),
    };
  }

  private invoke(
    request: HighlightViewRequest,
    call: HighlightSheetCall,
  ): Promise<HighlightModelResult<HighlightObserveReply>> {
    const { ctx } = request;
    return this.ports.models.invokePlatform({
      requestId: `${HIGHLIGHT_OBSERVE_REQUEST_PREFIX}:${ctx.job.id}:${call.rowKey}`,
      jobId: ctx.job.id,
      userId: ctx.job.userId,
      stage: HighlightStage.OBSERVE,
      chain: HighlightPlatformChain.VISION,
      policy: ctx.policy,
      prompt: {
        system: HIGHLIGHT_OBSERVE_SYSTEM_PROMPT,
        user: buildHighlightObservePrompt(request.material, call.batch),
      },
      images: call.images,
      schema: highlightObserveReplySchema,
      maxOutputTokens: HIGHLIGHT_OBSERVE_MAX_OUTPUT_TOKENS,
      signal: request.signal,
    });
  }

  /** Null when a sheet is gone, too large or not a JPEG: the request is not sent short. */
  private async read(
    batch: readonly HighlightReadableSheet[],
  ): Promise<HighlightModelImage[] | null> {
    const images: HighlightModelImage[] = [];
    for (const sheet of batch) {
      const bytes = await this.files.readBounded(sheet.path, HIGHLIGHT_MODEL_MAX_IMAGE_BYTES);
      if (bytes?.subarray(0, 3).toString('hex') !== HIGHLIGHT_JPEG_MAGIC_HEX) return null;
      images.push({ base64: bytes.toString('base64') });
    }
    return images;
  }
}
