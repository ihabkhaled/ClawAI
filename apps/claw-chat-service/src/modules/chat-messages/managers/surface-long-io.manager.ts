import { Injectable, Optional } from '@nestjs/common';

import { LongIoPolicy } from '../../../common/enums/long-io-policy.enum';
import { ModelContextWindowClient } from '../clients/model-context-window.client';
import { StreamCancellationService } from '../services/stream-cancellation.service';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type { LongInputResult, StopScope } from '../types/long-input.types';
import type {
  SurfaceFinishRequest,
  SurfaceFit,
  SurfaceFitRequest,
  SurfaceReadRequest,
} from '../types/surface-long-io.types';
import { fitContextToLane } from '../utilities/file-window-fit.utility';
import { withPlanInputRoom } from '../utilities/plan-input-room.utility';
import { partsPerLane } from '../utilities/long-input.utility';
import { bindLabRunStop } from '../utilities/lab-run.utility';
import { latestUserTurnText } from '../utilities/quoted-turn.utility';
import { openStopScope } from '../utilities/stop-scope.utility';
import { LongInputReaderManager } from './long-input-reader.manager';
import { LongOutputManager } from './long-output.manager';
import { MediaFinalStepManager } from './media-final-step.manager';

/**
 * "Read it all, write it all" for every chat surface that is not the normal chat path (rule 59, ADR-231 amendment
 * 2026-11-28): Compare lanes, Consensus candidates, Escalation tiers and the labs.
 *
 * It owns no logic of its own beyond naming the model: it fits the shared context to that model's own window
 * (`fit`), has the ONE reader read what does not fit (`read` -> `LongInputReaderManager`, every part one metered
 * `callProvider` call), and has the ONE continuer finish an answer the output limit cut
 * (`finish` -> `LongOutputManager`), asking the surface's own call for the rest. A file that fits takes the old path:
 * the context comes back unchanged and nothing is called.
 */
@Injectable()
export class SurfaceLongIoManager {
  /** The Stop scope of each whole run held here (Compare, Repair), by thread. */
  private readonly runs = new Map<string, StopScope>();

  constructor(
    private readonly reader: LongInputReaderManager,
    private readonly output: LongOutputManager,
    private readonly windows: ModelContextWindowClient,
    // Optional so hand-built specs keep their shape. Absent: a Stop does not reach a surface's reading.
    @Optional() private readonly cancellation?: StreamCancellationService,
    @Optional() private readonly mediaTurns?: MediaFinalStepManager,
  ) {}

  /**
   * Runs a whole run that no orchestrated turn already holds (Compare, Repair) under the thread's Stop key, so
   * `POST .../stream/:threadId/cancel` ends its reading and its continuations.
   */
  async underStop<T>(threadId: string, work: () => Promise<T>): Promise<T> {
    const scope = openStopScope(this.cancellation, threadId);
    this.runs.set(threadId, scope);
    bindLabRunStop(scope.stopped);
    try {
      return await work();
    } finally {
      if (this.runs.get(threadId) === scope) {
        this.runs.delete(threadId);
      }
      scope.close();
    }
  }

  /**
   * The context fitted to this model's own window, without calling any model. A window the catalog does not know
   * keeps the shared fit.
   */
  async fit(request: SurfaceFitRequest): Promise<SurfaceFit> {
    const unchanged = { context: request.context, threadSettings: request.threadSettings };
    if (request.policy === LongIoPolicy.NONE || !this.hasTextFiles(request.context)) {
      return unchanged;
    }
    const window = await this.windows.findContextWindowTokens(request.provider, request.model);
    if (window === null || window <= 0) {
      return unchanged;
    }
    const threadSettings = withPlanInputRoom(
      {
        ...(request.threadSettings ?? {}),
        provider: request.provider,
        contextWindowTokens: window,
      },
      request.context.modelBudget,
    );
    return {
      threadSettings,
      context: fitContextToLane(request.context, threadSettings, this.requestOf(request)),
    };
  }

  /**
   * Before the answer call: what the model is shown. Files that fit its window come whole; a bigger one is read in
   * parts sized to its window. `answer` is set when the request is carried out on every part (that IS the answer),
   * or when the user stopped the reading (`finishReason: 'cancelled'`): either way the surface makes no answer call.
   */
  async read(request: SurfaceReadRequest): Promise<LongInputResult> {
    const fit = request.fitted ?? (await this.fit(request));
    if (
      request.policy === LongIoPolicy.NONE ||
      (fit.context.oversizedFiles ?? []).length === 0 ||
      fit.context.threadMessages.length === 0
    ) {
      return { context: fit.context, answer: null };
    }
    const threadId = this.threadOf(fit.context);
    const scope = this.stopScope(threadId);
    try {
      return await this.reader.readFor({
        context: fit.context,
        request: this.requestOf({ ...request, context: fit.context }),
        allowEachPart: request.policy === LongIoPolicy.FULL,
        target: {
          provider: request.provider,
          model: request.model,
          routingMode: request.routingMode,
          threadId,
          requestKey: request.requestKey,
          threadSettings: fit.threadSettings,
          ledgerContext: request.ledgerContext,
          maxParts: partsPerLane(request.readingLanes ?? 1),
          lane: request.lane,
          stream: request.stream,
          stopped: scope.stopped,
          shareNotes: request.shareNotes,
        },
      });
    } finally {
      scope.close();
    }
  }

  /** After the answer call: an answer cut by the output limit is continued until it ends. */
  async finish(request: SurfaceFinishRequest): Promise<LlmResponse> {
    if (request.policy === LongIoPolicy.NONE || !this.output.isCut(request.response)) {
      return request.response;
    }
    const threadId = this.threadOf(request.context);
    const scope = this.stopScope(threadId);
    try {
      return await this.output.completeWith(
        {
          response: request.response,
          context: request.context,
          threadId,
          anchor: [...request.context.threadMessages].reverse().find((m) => m.role === 'USER'),
          lane: request.lane,
          stopped: scope.stopped,
        },
        request.next,
      );
    } finally {
      scope.close();
    }
  }

  /** The run's own Stop scope, else the orchestrated turn's, else one held just for this piece of work. */
  private stopScope(threadId: string): StopScope {
    const run = this.runs.get(threadId);
    if (run !== undefined) {
      return { stopped: run.stopped, close: () => {} };
    }
    const turn = this.mediaTurns?.turnStop(threadId);
    return turn === undefined
      ? openStopScope(this.cancellation, threadId)
      : { stopped: turn, close: () => {} };
  }

  private hasTextFiles(context: AssembledContext): boolean {
    return (
      (context.oversizedFiles ?? []).length > 0 ||
      context.fileContents.some((file) => (file.extractedText ?? '').length > 0)
    );
  }

  private threadOf(context: AssembledContext): string {
    return context.threadMessages.at(-1)?.threadId ?? '';
  }

  private requestOf(request: {
    context: AssembledContext;
    fallbackRequest?: string | undefined;
  }): string {
    return latestUserTurnText(request.context.threadMessages) ?? request.fallbackRequest ?? '';
  }
}
