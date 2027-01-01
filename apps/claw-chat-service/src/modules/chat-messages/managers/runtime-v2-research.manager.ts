import { Injectable, Logger, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';

import { NarrationKind } from '../../../common/enums/narration-kind.enum';
import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { RuntimeRunStoppedException } from '../../../common/errors';
import { detectPromptUrls } from '../../../common/utilities/prompt-url.utility';
import { MessageRole } from '../../../generated/prisma';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import {
  RUNTIME_V2_RESEARCH_CALLER,
  RUNTIME_V2_RESEARCH_RUNNER,
} from '../constants/runtime-v2-research.constants';
import { THREAD_HISTORY_FETCH_LIMIT } from '../../../common/constants';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { RuntimeV2Store } from '../repositories/runtime-v2.store';
import { AccessControlService } from '../services/access-control.service';
import { NarrationService } from '../services/narration.service';
import { PastedLinkAbuseService } from '../services/pasted-link-abuse.service';
import { RuntimeV2RunStopService } from '../services/runtime-v2-run-stop.service';
import { StreamCancellationService } from '../services/stream-cancellation.service';
import type { MessageRoutedData } from '../types/execution.types';
import type {
  RuntimeV2ResearchOutcome,
  RuntimeV2ResearchRunner,
} from '../types/runtime-v2-research.types';
import type { RuntimeV2BoundInput } from '../types/runtime-v2-store.types';
import type { ResearchRunResponse } from '../types/research.types';
import { redactArchivePasswords } from '../utilities/archive-password.utility';
import { isTrivialUserText } from '../utilities/attachment-only-turn.utility';
import { localOnlyTurnOf, runInLocalOnlyScope } from '../utilities/local-only-turn.utility';
import { pluginRefsFor } from '../utilities/plugin-refs.utility';
import { bundleOf } from '../utilities/research-orchestration.utility';
import { storedResearchRequest } from '../utilities/runtime-v2-research.utility';
import type { RuntimeV2ResearchRequest } from '../types/runtime-v2-research-request.types';
import type { JsonObject } from '../../../common/types/database-json.types';

/**
 * Runs the web research a Runtime V2 run asked for, before its first model turn.
 *
 * It owns no research of its own: the search, the plan check, the AUTO planner, the narration and the progress events
 * are the ordinary send's (`ChatMessagesService.runResearchForIntent`), and the evidence is stored on the run's first
 * user message under the key an ordinary message uses, so every turn of the run reads it the same way.
 *
 * Read-only runs only. A run that can write gets no web text from the platform: its own web tool is there, under the
 * approvals of the user's chosen mode.
 */
@Injectable()
export class RuntimeV2ResearchManager {
  private readonly logger = new Logger(RuntimeV2ResearchManager.name);

  constructor(
    // The runner owns the chat execution that owns the loop, so it is looked up when needed, never injected.
    private readonly moduleRef: ModuleRef,
    private readonly messages: ChatMessagesRepository,
    private readonly store: RuntimeV2Store,
    private readonly access: AccessControlService,
    private readonly narration: NarrationService,
    private readonly cancellation: StreamCancellationService,
    private readonly threads: ChatThreadsRepository,
    @Optional() private readonly runStop?: RuntimeV2RunStopService,
    @Optional() private readonly pastedLinks?: PastedLinkAbuseService,
  ) {}

  /**
   * Never fails the run: a research that could not be done is stored as failed, narrated and told to the model. Only
   * the run's own end (`RuntimeRunStoppedException`) is thrown.
   */
  async run(
    binding: RuntimeV2BoundInput,
    payload: MessageRoutedData,
    threadRoutingMode: string | null | undefined,
  ): Promise<void> {
    const message = await this.messages.findById(binding.messageId);
    const request = storedResearchRequest(message?.metadata);
    if (message === null || request === null || isTrivialUserText(message.content)) return;
    if (!request.readOnly) {
      // AUTO is no request for the web, so there is nothing to tell the user about it.
      await this.keep(
        binding,
        request.mode === ResearchMode.AUTO ? 'not-needed' : 'withheld',
        null,
      );
      return;
    }
    void this.pastedLinks?.report({
      userId: binding.ownerId,
      content: message.content,
      researchMode: request.mode,
    });
    const { outcome, run } = await this.research(
      binding,
      payload,
      threadRoutingMode,
      request,
      redactArchivePasswords(message.content),
      message.metadata,
    );
    await this.keep(binding, outcome, run);
  }

  private async research(
    binding: RuntimeV2BoundInput,
    payload: MessageRoutedData,
    threadRoutingMode: string | null | undefined,
    request: RuntimeV2ResearchRequest,
    intent: string,
    metadata: unknown,
  ): Promise<{ outcome: RuntimeV2ResearchOutcome; run: ResearchRunResponse | null }> {
    try {
      // Asked again here: the plan may have changed since the run was admitted.
      if (!(await this.access.hasResearchAccess(binding.ownerId))) {
        return { outcome: 'failed', run: null };
      }
      // AUTO alone, as normal chat: a connected app's words never go to web search. A link is still opened.
      const linksOnly =
        request.mode === ResearchMode.AUTO &&
        (await this.isHeldOffTheWeb(binding, request, intent, metadata));
      if (linksOnly && detectPromptUrls(intent).length === 0) {
        return { outcome: 'not-needed', run: null };
      }
      const picked = payload.routingMode === 'MANUAL_MODEL';
      const run = await this.untilStopped(binding, () =>
        runInLocalOnlyScope(localOnlyTurnOf(payload.routingMode, threadRoutingMode, []), () =>
          this.runner().runResearchForIntent(
            binding.ownerId,
            RUNTIME_V2_RESEARCH_CALLER,
            binding.threadId,
            intent,
            {
              mode: request.mode,
              providerId: request.providerId,
              forcedProvider: picked ? binding.provider : undefined,
              forcedModel: picked ? binding.model : undefined,
              fileIds: request.fileIds,
              ...(linksOnly ? { linksOnly } : {}),
            },
          ),
        ),
      );
      // AUTO answering nothing means the planner kept off the web, which is not a failure.
      if (run === null && request.mode === ResearchMode.AUTO) {
        return { outcome: 'not-needed', run: null };
      }
      const found = run === null ? 0 : (bundleOf(run)?.items.length ?? 0);
      return { outcome: found > 0 ? 'done' : 'failed', run };
    } catch (error: unknown) {
      if (error instanceof RuntimeRunStoppedException) throw error;
      this.logger.warn(
        `run ${binding.runId}: research failed - ${error instanceof Error ? error.message : 'error'}`,
      );
      return { outcome: 'failed', run: null };
    }
  }

  /** Held by its own words, or, for a sub-agent, by the run that started it: its task text may name no app. */
  private async isHeldOffTheWeb(
    binding: RuntimeV2BoundInput,
    request: RuntimeV2ResearchRequest,
    intent: string,
    metadata: unknown,
  ): Promise<boolean> {
    const { ownerId, threadId } = binding;
    const refs = pluginRefsFor(undefined, metadata);
    if (await this.runner().keepsOffTheWeb(ownerId, threadId, refs, intent)) return true;
    const parent = request.parentThreadId;
    return parent !== undefined && this.isParentHeldOffTheWeb(ownerId, parent);
  }

  /** A parent thread that is not the owner's is never read, and holds: the field can only narrow a run. */
  private async isParentHeldOffTheWeb(ownerId: string, threadId: string): Promise<boolean> {
    if ((await this.threads.findById(threadId))?.userId !== ownerId) return true;
    const newestFirst = await this.messages.findRecentByThreadId(
      threadId,
      THREAD_HISTORY_FETCH_LIMIT,
    );
    const asked = newestFirst.find((message) => message.role === MessageRole.USER);
    if (asked === undefined) return false;
    const refs = pluginRefsFor(undefined, asked.metadata);
    return this.runner().keepsOffTheWeb(ownerId, threadId, refs, asked.content);
  }

  /**
   * The wait ends the moment the run is cancelled. The thread's Stop key is held meanwhile, so the research path
   * starts no further round after it. A request already sent to research-service is not aborted.
   */
  private untilStopped<T>(binding: RuntimeV2BoundInput, work: () => Promise<T>): Promise<T> {
    if (this.runStop === undefined) return work();
    return this.runStop.guard(binding, async (signal) => {
      const owned =
        this.cancellation.getController(binding.threadId) === undefined
          ? this.cancellation.register(binding.threadId)
          : undefined;
      let stop = (): void => undefined;
      const stopped = new Promise<never>((_resolve, reject) => {
        stop = (): void => {
          owned?.abort();
          reject(new RuntimeRunStoppedException());
        };
        signal.addEventListener('abort', stop, { once: true });
      });
      try {
        return await Promise.race([work(), stopped]);
      } finally {
        signal.removeEventListener('abort', stop);
        // A turn that took the thread over meanwhile keeps its own Stop key.
        if (owned !== undefined && this.cancellation.getController(binding.threadId) === owned) {
          this.cancellation.release(binding.threadId);
        }
      }
    });
  }

  /** Stores the outcome over the message as it is NOW, and nothing at all once the run has ended. */
  private async keep(
    binding: RuntimeV2BoundInput,
    outcome: RuntimeV2ResearchOutcome,
    run: ResearchRunResponse | null,
  ): Promise<void> {
    // A cancelled run may already be purged (zero retention): nothing is written back.
    if (await this.store.hasRunEnded(binding)) throw new RuntimeRunStoppedException();
    if (outcome === 'failed' || outcome === 'withheld') {
      await this.narration.append(binding.threadId, { kind: NarrationKind.RESEARCH_FAILED });
    }
    try {
      const current = await this.messages.findById(binding.messageId);
      const metadata = current?.metadata;
      if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) return;
      await this.messages.updateMetadata(binding.messageId, {
        ...metadata,
        ...(run === null ? {} : this.runner().buildResearchMetadata(run, undefined)),
        runtimeV2Research: outcome,
      } as JsonObject);
    } catch (error: unknown) {
      this.logger.warn(
        `run ${binding.runId}: research not kept - ${error instanceof Error ? error.message : 'error'}`,
      );
    }
  }

  private runner(): RuntimeV2ResearchRunner {
    return this.moduleRef.get<RuntimeV2ResearchRunner>(RUNTIME_V2_RESEARCH_RUNNER, {
      strict: false,
    });
  }
}
