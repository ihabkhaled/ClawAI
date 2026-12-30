import { LongIoPolicy } from '../../../common/enums/long-io-policy.enum';
import type { MediaGenerationRef } from '../types/media-tools.types';
import {
  labToolMetaPart,
  readStoredContentRefusal,
  readStoredMediaGenerations,
} from '../utilities/media-metadata.utility';
import { linkableAnswer, surfaceResearchMetaPart } from '../utilities/stored-citations.utility';
import { raiseTaint, usedOutsideText } from '../utilities/plugin-taint.utility';
import type { AssembledContext } from '../types/context.types';
import { attachmentMemoryMetaPart } from '../utilities/attachment-memory.utility';
import type { AttachmentMemoryPart } from '../types/attachment-memory.types';
import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { ModelSelectionMode } from '../../../common/enums/model-selection-mode.enum';
import { OrchestrationStageStatus } from '../../../common/enums/orchestration-stage-status.enum';
import { RepairType } from '../../../common/enums/repair-type.enum';
import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { ChatStreamService } from '../services/chat-stream.service';
import { AdvancedModuleModelSelectionService } from '../services/advanced-module-model-selection.service';
import { LocalModelSelectionService } from '../services/local-model-selection.service';
import { ChatContextGatewayManager } from './chat-context-gateway.manager';
import { withRunWorkspace } from '../utilities/surface-search-run.utility';
import { ModeExecutionGatewayManager } from './mode-execution-gateway.manager';
import { pluginRefsMetadata } from '../utilities/plugin-refs.utility';
import { trackBackgroundRun } from '../utilities/background-run.utility';
import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { MODE_HISTORY_MESSAGE_LIMIT } from '../constants/chat-context-gateway.constants';
import { TokenLedgerContext } from '@claw/shared-types';
import { ResearchEnricherManager } from './research-enricher.manager';
import type { RepairMessageDto } from '../dto/repair-message.dto';
import type { ResearchOrchestrationResult } from '../types/research-enricher.types';
import type { AnswerRepairResponse } from '../types/answer-repair.types';
import type { AdvancedModelSelectionResolution } from '../types/advanced-model-selection.types';
import type { ChatContextBundle } from '../types/chat-context-gateway.types';
import { PAYG_WORKFLOW_ANSWER_REPAIR } from '../constants/payg.constants';

import { resolveOrchestrationThread } from '../utilities/orchestration-thread.utility';
import { resolveLabCallTarget } from '../utilities/lab-model-target.utility';
import { userFacingErrorText } from '../utilities/provider-http-failure.utility';
import { PROVIDER_REQUEST_FAILED_MESSAGE } from '../constants/provider-credit.constants';

/**
 * Repairs an answer — with the conversation that produced it.
 *
 * This mode used to build one string, `buildRepairPrompt(originalContent,
 * repairTypes)`, and post it at `/api/v1/ollama/generate`. That carried the
 * same defect the judge had: the repairer saw the answer but not the question,
 * so a COMPLETENESS or FACTUALITY pass was scoring text against nothing. "Is
 * this complete?" has no answer without knowing what was asked, which files
 * were attached, or what the thread's system prompt told the model to be — and
 * the repairer was given none of it.
 *
 * Two further consequences nobody chose: the raw post pinned every repair to a
 * local model (an account with only a cloud connector could not repair at all),
 * and it metered through `meterOrchestrationCall` plus a hand-rolled
 * `recordUsage` — a second path to the ledger that `callProvider` already owns.
 */
@Injectable()
export class AnswerRepairManager {
  private readonly logger = new Logger(AnswerRepairManager.name);

  constructor(
    private readonly chatMessagesRepository: ChatMessagesRepository,
    private readonly chatThreadsRepository: ChatThreadsRepository,
    private readonly chatStreamService: ChatStreamService,
    private readonly chatContextGateway: ChatContextGatewayManager,
    private readonly modeExecutionGateway: ModeExecutionGatewayManager,
    private readonly researchEnricherManager: ResearchEnricherManager,
    private readonly advancedModelSelectionService?: AdvancedModuleModelSelectionService,
    private readonly localModelSelection?: LocalModelSelectionService,
  ) {}

  async executeRepair(
    userId: string,
    dto: RepairMessageDto,
    userToken: string,
  ): Promise<AnswerRepairResponse> {
    this.logger.log(
      `executeRepair: starting repair for user ${userId} with types=${dto.repairTypes.join(',')}`,
    );

    const threadId = await this.resolveThreadId(userId, dto);
    const originalContent = await this.resolveOriginalContent(dto, threadId);
    const selection = await this.resolveSelection(dto);

    const userMessage = await this.chatMessagesRepository.create({
      threadId,
      role: 'USER',
      // An attachment-only repair stores no invented text: the bubble shows
      // the attachments, and the gateway spells the request out per call.
      content:
        originalContent.length > 0 ? `Repair request: ${originalContent.slice(0, 100)}...` : '',
      metadata: {
        repairRequest: true,
        repairTypes: dto.repairTypes,
        modelSelection: selection,
        ...(dto.fileIds !== undefined && dto.fileIds.length > 0 ? { fileIds: dto.fileIds } : {}),
        ...pluginRefsMetadata(dto.pluginRefs, dto.platformCards),
      },
    });

    const isModelWritten = await this.isModelWritten(dto, threadId);
    void trackBackgroundRun(threadId, () =>
      this.executeInBackground(
        threadId,
        originalContent,
        dto.repairTypes,
        userId,
        selection,
        dto.researchMode,
        dto.researchProviderId,
        userToken,
        // The DTO DOES carry a message id: `repairMessageSchema.messageId` names
        // the earlier message being repaired. It is forwarded so the bundle is
        // the history AS IT WAS at that message — repairing turn 3 must not read
        // turns 4 through 20, which is precisely what `windowAt` is for.
        dto.messageId,
        dto.fileIds,
        isModelWritten,
      ),
    );

    return { messageId: userMessage.id, threadId };
  }

  private async executeInBackground(
    threadId: string,
    originalContent: string,
    repairTypes: RepairType[],
    userId: string,
    selection?: AdvancedModelSelectionResolution,
    researchMode?: ResearchMode,
    researchProviderId?: string,
    userToken?: string,
    routedMessageId?: string,
    fileIds?: string[],
    modelWrittenQuery = false,
  ): Promise<void> {
    const startTime = Date.now();
    try {
      const resolvedSelection = selection ?? (await this.buildAutoSelection());
      this.safeEmitStage(threadId, {
        label: 'Generating draft',
        status: OrchestrationStageStatus.ACTIVE,
        detail: `Analyzing original answer for ${String(repairTypes.length)} repair type(s)`,
        stageId: 'repair:draft',
      });
      const research = {
        threadId,
        mode: researchMode,
        query: originalContent,
        userToken: userToken ?? '',
        providerId: researchProviderId,
        modelWrittenQuery,
      };
      const enrichment = await this.researchEnricherManager.enrichForOrchestration(research);
      // One bundle: the conversation, files, memories and thread system prompt
      // the answer under repair was produced from. Without it a repair pass is
      // rewriting text it cannot check against anything.
      const { bundle, request } = withRunWorkspace(
        await this.buildRepairBundle(userId, threadId, routedMessageId, enrichment, fileIds),
        userId,
        { ...research, transcript: enrichment.transcript },
      );
      this.safeEmitStage(threadId, {
        label: 'Draft critique',
        status: OrchestrationStageStatus.ACTIVE,
        detail: `Repair types: ${repairTypes.join(', ')}`,
        stageId: 'repair:critique',
      });
      const repairedContent = await this.callRepairLlm(
        bundle,
        request,
        repairTypes,
        resolvedSelection,
      );

      const provider = resolvedSelection.actualProvider;
      const model = resolvedSelection.actualModel;
      this.safeEmitStage(threadId, {
        label: 'Repair applied',
        status: OrchestrationStageStatus.COMPLETED,
        detail: `${provider}/${model}`,
        stageId: 'repair:applied',
      });

      await this.storeRepairedMessage(
        threadId,
        repairedContent,
        repairTypes,
        resolvedSelection,
        enrichment.transcript,
        Date.now() - startTime,
        routedMessageId,
        bundle.context.attachmentMemory,
        bundle.context,
      );

      this.logger.log(
        `executeInBackground: repair complete for thread ${threadId}, types=${repairTypes.join(',')}`,
      );
      this.safeEmitStage(threadId, {
        label: 'Complete',
        status: OrchestrationStageStatus.COMPLETED,
        stageId: 'repair:complete',
      });
      this.chatStreamService.emitCompletion(threadId, provider, model);
    } catch (error: unknown) {
      await this.handleBackgroundFailure(threadId, error);
    }
  }

  private async buildRepairBundle(
    userId: string,
    threadId: string,
    routedMessageId: string | undefined,
    enrichment: ResearchOrchestrationResult,
    fileIds: string[] | undefined,
  ): Promise<ChatContextBundle> {
    return this.chatContextGateway.build({
      userId,
      threadId,
      surface: ChatSurface.REPAIR,
      historyLimit: MODE_HISTORY_MESSAGE_LIMIT,
      // Cut the history at the message being repaired, so the pass does not
      // read everything said after the answer it is fixing.
      ...(routedMessageId === undefined ? {} : { routedMessageId }),
      // The enricher's transcript used to be glued to the front of the repair
      // prompt by `prependResearchEvidence`, then merged as a plain
      // `personaInstruction` with no grounding flag. `researchEvidenceInstruction`
      // routes it through `injectResearchEvidenceIntoContext`, which sets
      // `researchGroundingInjected` so the final-user-turn reminder fires here
      // the same way it does for Compare/Consensus/Escalation.
      ...(enrichment.systemPrompt.length > 0
        ? { researchEvidenceInstruction: enrichment.systemPrompt }
        : {}),
      ...(fileIds !== undefined && fileIds.length > 0 ? { fileIds } : {}),
    });
  }

  private async storeRepairedMessage(
    threadId: string,
    repairedContent: string,
    repairTypes: RepairType[],
    selection: AdvancedModelSelectionResolution,
    transcript: ResearchOrchestrationResult['transcript'],
    latencyMs: number,
    sourceMessageId?: string,
    memory?: readonly AttachmentMemoryPart[],
    context?: AssembledContext,
  ): Promise<void> {
    const source = await this.sourceOf(sourceMessageId, threadId);
    // A repair rewrites text that may have come from a tool or from the web: the rewrite keeps that mark (N1).
    const runContext = source.outsideText && context !== undefined ? raiseTaint(context) : context;
    const provider = selection.actualProvider;
    const model = selection.actualModel;
    const research = surfaceResearchMetaPart(transcript);
    await this.chatMessagesRepository.create({
      threadId,
      role: 'ASSISTANT',
      content: linkableAnswer(repairedContent, research),
      provider,
      model,
      latencyMs,
      usedFallback: false,
      metadata: {
        repaired: true,
        repairTypes,
        repairProvider: provider,
        repairModel: model,
        modelSelection: selection,
        ...labToolMetaPart({ mediaGenerations: source.media, ...source.refusal }, runContext),
        ...attachmentMemoryMetaPart(memory),
        ...research,
      },
    });
  }

  /**
   * The message being repaired: a repair rewrites its text and keeps its media cards, and keeps its mark when that
   * text used a tool or outside text.
   */
  private async sourceOf(
    messageId: string | undefined,
    threadId: string,
  ): Promise<{
    media: MediaGenerationRef[];
    outsideText: boolean;
    refusal: ReturnType<typeof readStoredContentRefusal>;
  }> {
    if (messageId === undefined) return { media: [], outsideText: false, refusal: {} };
    const source = await this.findSourceInThread(messageId, threadId);
    return {
      media: readStoredMediaGenerations(source?.metadata),
      outsideText: usedOutsideText(source?.metadata),
      refusal: readStoredContentRefusal(source?.metadata),
    };
  }

  /**
   * A message id from the request is only trusted inside the caller's own thread: the thread was
   * resolved for this user, so a message from another thread (another user's) reads as missing.
   */
  private async findSourceInThread(
    messageId: string,
    threadId: string,
  ): Promise<Awaited<ReturnType<ChatMessagesRepository['findById']>>> {
    const message = await this.chatMessagesRepository.findById(messageId);
    return message?.threadId === threadId ? message : null;
  }

  private async handleBackgroundFailure(threadId: string, error: unknown): Promise<void> {
    const msg = userFacingErrorText(error, PROVIDER_REQUEST_FAILED_MESSAGE);
    this.logger.error(`executeInBackground: repair failed for thread ${threadId} — ${msg}`);
    this.safeEmitStage(threadId, {
      label: 'Repair failed',
      status: OrchestrationStageStatus.ERROR,
      detail: msg,
      stageId: 'repair:error',
    });
    this.chatStreamService.emitError(threadId, `Answer repair failed: ${msg}`);
    try {
      await this.storeErrorMessage(threadId, msg);
    } catch (storeError: unknown) {
      const storeMsg = storeError instanceof Error ? storeError.message : 'Unknown store error';
      this.logger.error(`executeInBackground: failed to store error message — ${storeMsg}`);
    }
  }

  /**
   * The repair hop, through the same chokepoint a chat turn uses.
   *
   * The repair instruction is a PERSONA, not prompt text. Gluing it in front of
   * the answer made the rubric part of what the user appeared to have typed, so
   * the model answered the concatenation instead of being told what job to do —
   * the same mistake role-pack made with its role instructions. The answer being
   * repaired is the `prompt`, appended as a user turn after the real
   * conversation rather than replacing it.
   */
  private async callRepairLlm(
    bundle: ChatContextBundle,
    originalContent: string,
    repairTypes: RepairType[],
    selection: AdvancedModelSelectionResolution,
  ): Promise<string> {
    const target = resolveLabCallTarget(selection.actualModel, selection);

    const response = await this.modeExecutionGateway.run({
      bundle: this.withRepairPersona(bundle, this.buildRepairPersona(repairTypes)),
      prompt: originalContent,
      provider: target.provider,
      model: target.model,
      ledgerContext: TokenLedgerContext.REPAIR,
      // A rewrite of an existing answer: the files are its background, read as notes.
      longIo: LongIoPolicy.NOTES,
      finishSearch: true,
      paygCall: {
        workflow: PAYG_WORKFLOW_ANSWER_REPAIR,
        requestId: `answer-repair:repair:${randomUUID()}`,
      },
    });

    // No `recordUsage` here: `callProvider` is the universal token-deduction
    // chokepoint and records every call that passes through it. The hand-rolled
    // one this method used to make was a second path to the same ledger.
    const repaired = (response.content ?? '').trim();
    if (repaired.length === 0) {
      throw new Error('The repair model returned an empty response');
    }

    return repaired;
  }

  /**
   * The repair rubric as a persona, derived locally from the single bundle.
   *
   * Asking the context gateway again just to attach this string would re-run
   * history, memory, attachment and cross-thread retrieval for a bundle that
   * differs by one field. The gateway's own `personaInstruction` handling is
   * exactly this append, so doing it here is the same result at one retrieval
   * set.
   *
   * Appended, never replacing: the thread's system prompt and the research
   * evidence already in the bundle are the user's instructions, and a repair
   * rubric is an addition to them.
   */
  private withRepairPersona(bundle: ChatContextBundle, instruction: string): ChatContextBundle {
    if (instruction.trim().length === 0) {
      return bundle;
    }
    const existing = bundle.context.systemPrompt;
    return {
      ...bundle,
      context: {
        ...bundle.context,
        systemPrompt:
          existing === null || existing.trim().length === 0
            ? instruction
            : `${existing}\n\n${instruction}`,
      },
    };
  }

  /**
   * The repair types, framed as who the model is for this call.
   *
   * This is `buildRepairPrompt` with the answer taken out of it: the answer now
   * reaches the model as the prompt turn, so the rubric no longer has to carry
   * a copy of it.
   */
  buildRepairPersona(repairTypes: RepairType[]): string {
    const instructions = repairTypes.map((type) => this.getRepairInstruction(type)).join('\n');

    return `You are a precision answer repair assistant. Repair the answer in the user's last message based on the requested repair types.

Repair types requested:
${instructions}

Return ONLY the repaired answer. Do not explain what you changed. Do not add preamble.`;
  }

  private getRepairInstruction(repairType: RepairType): string {
    const instructions: Record<RepairType, string> = {
      [RepairType.SCHEMA]:
        '- SCHEMA: Fix any malformed JSON, incorrect structure, or data format issues',
      [RepairType.FORMAT]:
        '- FORMAT: Fix markdown formatting, headers, lists, code blocks, and overall structure',
      [RepairType.COMPLETENESS]:
        '- COMPLETENESS: Expand shallow or incomplete sections, add missing key points',
      [RepairType.FACTUALITY]:
        '- FACTUALITY: Identify and correct factual errors, hallucinations, or incorrect claims',
    };
    return Object.entries(instructions).find(([k]) => k === repairType)?.[1] ?? '';
  }

  private async resolveThreadId(userId: string, dto: RepairMessageDto): Promise<string> {
    const thread = await resolveOrchestrationThread(this.chatThreadsRepository, userId, {
      threadId: dto.threadId,
      title: `Repair: ${(dto.content ?? '').slice(0, 50)}`,
      routingMode: 'MANUAL_MODEL',
      contextPackIds: dto.contextPackIds,
    });
    return thread.id;
  }

  private async resolveOriginalContent(dto: RepairMessageDto, threadId: string): Promise<string> {
    if (dto.content !== undefined && dto.content.length > 0) {
      return dto.content;
    }
    if (dto.messageId !== undefined) {
      const message = await this.findSourceInThread(dto.messageId, threadId);
      if (message) {
        return message.content;
      }
    }
    // The schema accepts files alone; the attachment is then what is repaired.
    if ((dto.fileIds?.length ?? 0) > 0) {
      return '';
    }
    throw new Error('Could not resolve original content to repair');
  }

  /** True when what is repaired is a stored answer rather than anything the user typed. */
  private async isModelWritten(dto: RepairMessageDto, threadId: string): Promise<boolean> {
    if ((dto.content?.length ?? 0) > 0 || dto.messageId === undefined) {
      return false;
    }
    const source = await this.findSourceInThread(dto.messageId, threadId);
    return source !== null && source !== undefined && source.role !== 'USER';
  }

  private async storeErrorMessage(threadId: string, errorMsg: string): Promise<void> {
    await this.chatMessagesRepository.create({
      threadId,
      role: 'ASSISTANT',
      content: `Answer repair failed: ${errorMsg}`,
      provider: 'repair',
      model: 'repair',
      usedFallback: false,
      metadata: { repaired: false, error: true },
    });
  }

  private async resolveModel(model?: string): Promise<string> {
    return model && model !== 'AUTO'
      ? model
      : (this.localModelSelection?.resolveDefaultModel() ?? 'AUTO');
  }

  private safeEmitStage(
    threadId: string,
    payload: {
      label: string;
      status: OrchestrationStageStatus;
      detail?: string;
      stageId?: string;
    },
  ): void {
    try {
      this.chatStreamService.emitOrchestrationStage(threadId, payload);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown emit error';
      this.logger.warn(`safeEmitStage: failed to emit "${payload.label}" — ${msg}`);
    }
  }

  private async resolveSelection(dto: RepairMessageDto): Promise<AdvancedModelSelectionResolution> {
    return this.advancedModelSelectionService
      ? this.advancedModelSelectionService.resolveSelection(
          {
            modelSelectionMode: dto.modelSelectionMode,
            requestedProvider: dto.requestedProvider ?? dto.targetProvider,
            requestedModel: dto.requestedModel ?? dto.targetModel,
            requestedDisplayName: dto.requestedDisplayName,
            selectedModelSource: dto.selectedModelSource,
          },
          await this.resolveModel(),
        )
      : this.buildAutoSelection({
          requestedProvider: dto.requestedProvider ?? dto.targetProvider ?? 'local-ollama',
          requestedModel: dto.requestedModel ?? dto.targetModel ?? null,
          requestedDisplayName: dto.requestedDisplayName,
          selectedModelSource: dto.selectedModelSource ?? null,
        });
  }

  private async buildAutoSelection(
    overrides?: Partial<AdvancedModelSelectionResolution>,
  ): Promise<AdvancedModelSelectionResolution> {
    const actualModel =
      overrides?.actualModel ?? overrides?.requestedModel ?? (await this.resolveModel());
    return {
      modelSelectionMode: overrides?.requestedModel
        ? ModelSelectionMode.MANUAL_MODEL
        : ModelSelectionMode.AUTO,
      requestedProvider: overrides?.requestedProvider ?? null,
      requestedModel: overrides?.requestedModel ?? null,
      requestedDisplayName: overrides?.requestedDisplayName ?? null,
      selectedModelSource: overrides?.selectedModelSource ?? null,
      actualProvider: 'local-ollama',
      actualModel,
    };
  }
}
