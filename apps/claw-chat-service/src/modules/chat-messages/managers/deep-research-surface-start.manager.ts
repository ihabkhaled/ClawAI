import type { DeepResearchQuoteLine } from '@claw/shared-types';
import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import {
  DEEP_RESEARCH_MESSAGE_KEYS,
  DEEP_RESEARCH_SURFACE_REFUSED_CODE,
} from '../constants/deep-research.constants';
import { DEEP_RESEARCH_SURFACE_SEND_ONLY_FIELDS } from '../constants/deep-research-surface-spec.constants';
import {
  DEEP_RESEARCH_SURFACE_LOCAL_ONLY_MESSAGE,
  DEEP_RESEARCH_SURFACE_METADATA_KEY,
  DEEP_RESEARCH_SURFACE_NEEDS_TEXT_MESSAGE,
} from '../constants/deep-research-surface.constants';
import { DeepResearchReportLength } from '../enums/deep-research-report-length.enum';
import { DeepResearchIdPart } from '../enums/deep-research-start-kind.enum';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import type {
  DeepResearchDisclosureConsent,
  DeepResearchScopeChoice,
} from '../types/deep-research.types';
import type {
  DeepResearchSurfaceAccepted,
  DeepResearchSurfaceMarker,
  DeepResearchSurfaceRequest,
  DeepResearchSurfaceSend,
} from '../types/deep-research-surface.types';
import { isTrivialUserText } from '../utilities/attachment-only-turn.utility';
import { derivedId } from '../utilities/deep-research-derived-id.utility';
import { deepResearchScopeOf } from '../utilities/deep-research-scope-choice.utility';
import {
  requestPicks,
  surfaceSpec,
  surfaceThreadTitle,
} from '../utilities/deep-research-surface-spec.utility';
import { surfaceRunModels } from '../utilities/deep-research-surface-models.utility';
import { resolveOrchestrationThread } from '../utilities/orchestration-thread.utility';
import { DeepResearchStartManager } from './deep-research-start.manager';
import { DeepResearchSurfacePreflightManager } from './deep-research-surface-preflight.manager';
import { redactArchiveHistory } from '../utilities/archive-history.utility';

/**
 * The first half of Deep research on a surface (ADR-307, rule 59): ONE job per send, whatever the number of models.
 * It goes through the very same admission as normal chat (`DeepResearchStartManager.start`: consent, the monthly count,
 * the dollar, the idempotent request key), stores the user's message and the job's card, and remembers the surface's
 * validated request on the card. The models are asked later, when the sources are ready (`DeepResearchSurfaceRunManager`).
 * Nothing is stored and nothing is charged when admission refuses.
 */
@Injectable()
export class DeepResearchSurfaceStartManager {
  constructor(
    private readonly starts: DeepResearchStartManager,
    private readonly messages: ChatMessagesRepository,
    private readonly threads: ChatThreadsRepository,
    private readonly preflight: DeepResearchSurfacePreflightManager,
  ) {}

  async start(send: DeepResearchSurfaceSend): Promise<DeepResearchSurfaceAccepted> {
    this.assertCanStart(send);
    const clientRequestId = this.requestIdOf(send.request);
    // A network retry of the same send answers with what the first one stored, before anything else is made.
    const replay = await this.replayOf(send.userId, clientRequestId);
    if (replay !== null) {
      return replay;
    }
    // EVERY model the surface will run is checked, and their estimates added up, before anything is stored or paid.
    const runModels = surfaceRunModels(send.kind, send.request);
    if (runModels.length > 0) {
      await this.preflight.assertCanRun(send.userId, runModels);
    }
    const content = this.contentOf(send.request) || send.topic;
    const pick = send.picks[0] ?? requestPicks(send.request)[0];
    const existingThread =
      typeof send.request['threadId'] === 'string' && send.request['threadId'] !== '';
    const thread = await resolveOrchestrationThread(this.threads, send.userId, {
      threadId: this.stringField(send.request, 'threadId'),
      title: surfaceThreadTitle(send.kind, send.request, send.topic),
      routingMode: surfaceSpec(send.kind).routingMode,
      contextPackIds: this.stringList(send.request['contextPackIds']),
    });
    const cardId = derivedId(send.userId, clientRequestId, DeepResearchIdPart.ASSISTANT);
    const marker: DeepResearchSurfaceMarker = { kind: send.kind, cardId };
    try {
      const recent = redactArchiveHistory(
        (await this.messages.findRecentByThreadId(thread.id, 6)).reverse(),
      );
      // Its shape was checked by the surface's DTO (`deepResearchFields`).
      const consent = send.request['disclosureConsent'] as
        DeepResearchDisclosureConsent | undefined;
      const user = await this.starts.start({
        userId: send.userId,
        threadId: thread.id,
        topic: send.topic,
        provider: pick?.provider,
        model: pick?.model,
        confirmedPaid: send.request['confirmedPaid'] === true,
        ...this.moneyOf(send.request),
        // Shape checked by the surface's DTO (`deepResearchFields`).
        scope: deepResearchScopeOf(send.request as DeepResearchScopeChoice),
        ...(typeof send.request['focus'] === 'string' ? { focus: send.request['focus'] } : {}),
        ...(consent === undefined ? {} : { disclosureConsent: consent }),
        ...(send.request['smallerReport'] === true
          ? { reportLength: DeepResearchReportLength.SMALL }
          : {}),
        clientRequestId,
        recentTurns: recent,
        surface: {
          kind: send.kind,
          threadId: thread.id,
          userMessageId: derivedId(send.userId, clientRequestId, DeepResearchIdPart.USER),
          request: this.keptRequest(send.request, thread.id),
        },
        storeUserMessage: (messageId) =>
          this.messages.create({
            id: messageId,
            threadId: thread.id,
            role: 'USER',
            content,
            metadata: { [DEEP_RESEARCH_SURFACE_METADATA_KEY]: { ...marker } },
          }),
      });
      return { messageId: user.id, threadId: thread.id };
    } catch (error: unknown) {
      // A refusal (consent, no credit, a model that cannot write) leaves nothing behind, a thread made for it included.
      if (!existingThread) {
        await this.threads.delete(thread.id).catch(() => {});
      }
      throw error;
    }
  }

  /** The price, budget and options the person agreed to. Their shape was checked by the surface's DTO. */
  private moneyOf(request: DeepResearchSurfaceRequest): {
    confirmedPriceMicroUsd?: number;
    budgetMicroUsd?: number;
    options?: DeepResearchQuoteLine[];
  } {
    const confirmedPrice = request['confirmedPriceMicroUsd'];
    const budget = request['budgetMicroUsd'];
    const options = request['deepResearchOptions'] as DeepResearchQuoteLine[] | undefined;
    return {
      ...(typeof confirmedPrice === 'number' ? { confirmedPriceMicroUsd: confirmedPrice } : {}),
      ...(typeof budget === 'number' ? { budgetMicroUsd: budget } : {}),
      ...(options === undefined ? {} : { options }),
    };
  }

  private assertCanStart(send: DeepResearchSurfaceSend): void {
    if (send.localOnly) {
      throw this.refusal(DEEP_RESEARCH_SURFACE_LOCAL_ONLY_MESSAGE);
    }
    // A voice note or an attachment alone has no written question to research.
    if (isTrivialUserText(send.topic)) {
      throw this.refusal(DEEP_RESEARCH_SURFACE_NEEDS_TEXT_MESSAGE);
    }
  }

  private refusal(message: string): BusinessException {
    return new BusinessException(
      message,
      DEEP_RESEARCH_SURFACE_REFUSED_CODE,
      HttpStatus.BAD_REQUEST,
      DEEP_RESEARCH_MESSAGE_KEYS.surface,
    );
  }

  /** The send's own id, or a fresh one when an older client sent none (it then has no retry protection). */
  private requestIdOf(request: DeepResearchSurfaceRequest): string {
    const id = request['clientRequestId'];
    return typeof id === 'string' && id !== '' ? id : randomUUID();
  }

  /** The user message of an earlier attempt of this send, found by its stable id and never of another user's chat. */
  private async replayOf(
    userId: string,
    clientRequestId: string,
  ): Promise<DeepResearchSurfaceAccepted | null> {
    const stored = await this.messages.findById(
      derivedId(userId, clientRequestId, DeepResearchIdPart.USER),
    );
    if (stored === null) {
      return null;
    }
    const thread = await this.threads.findById(stored.threadId);
    return thread?.userId === userId ? { messageId: stored.id, threadId: stored.threadId } : null;
  }

  private contentOf(request: DeepResearchSurfaceRequest): string {
    const content = request['content'];
    return typeof content === 'string' ? content : '';
  }

  private stringField(request: DeepResearchSurfaceRequest, key: string): string | undefined {
    const value: unknown = Reflect.get(request, key);
    return typeof value === 'string' && value !== '' ? value : undefined;
  }

  private stringList(value: unknown): string[] | undefined {
    return Array.isArray(value) && value.every((item): item is string => typeof item === 'string')
      ? value
      : undefined;
  }

  /** The validated request as the run will be made from it: the thread fixed, the send-only fields dropped. */
  private keptRequest(
    request: DeepResearchSurfaceRequest,
    threadId: string,
  ): DeepResearchSurfaceRequest {
    return {
      ...Object.fromEntries(
        Object.entries(request).filter(
          ([key]) => !DEEP_RESEARCH_SURFACE_SEND_ONLY_FIELDS.includes(key),
        ),
      ),
      threadId,
    };
  }
}
