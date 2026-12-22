import { latestUserTurnText } from '../utilities/quoted-turn.utility';
import { isEmptyOrPromptEcho } from '@claw/shared-utilities';
import { type Logger } from '@nestjs/common';
import { type CachedSettingsReader } from '@claw/shared-settings';
import { LocalModelRole, PaygSurface, TokenLedgerContext } from '@claw/shared-types';
import { randomUUID } from 'node:crypto';
import { BusinessException } from '../../../common/errors';
import { FILE_GENERATION_PROVIDER } from '../../../common/constants';
import type { LlmResponse, ThreadSettings } from '../types/execution.types';
import type { AssembledContext } from '../types/context.types';
import { type LocalModelSelectionService } from '../services/local-model-selection.service';
import { type AccessControlService } from '../services/access-control.service';
import { PAYG_WORKFLOW_FILE_CONTENT } from '../constants/payg.constants';
import { type FileWriterCandidatesClient } from '../clients/file-writer-candidates.client';
import type { FileContentCandidate, FileContentCandidateOptions } from '../types/file-writer.types';
import {
  fileLimitResponse,
  fileWriterMemories,
  fileWriterSystemPrompt,
  unwrapWholeCodeFence,
} from '../utilities/file-format.utility';
import { stripWriterReasoning, toFileContentCandidates } from '../utilities/file-writer.utility';
import { buildFileGenerationExecutionOptions } from '../utilities/execution-options.utility';
import { isPaygRefusal } from '../utilities/payg-refusal.utility';
import { splitBufferedReasoning } from '../utilities/buffered-reasoning.utility';
import { FileRenderClient } from '../clients/file-render.client';
import {
  cancelledFileReply,
  fileRefusalReply,
  formatNote,
} from '../utilities/file-refusal.utility';
import { authoritativeTurnIntent } from '../utilities/turn-intent.utility';
import { decideWriterFormat, writerRefusalReason } from '../utilities/writer-format.utility';
import type { WriterFormatDecision, WrittenFile } from '../types/link-file-turn.types';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import type { ChatProviderCaller } from '../types/chat-execution-collaborators.types';

/**
 * The FILE_GENERATION lane: takes one file from the allowance, has a writer model
 * produce the text through the billed chokepoint, then hands it to file-generation-service.
 */
export class FileGenerationDispatchManager {
  constructor(
    private readonly logger: Logger,
    private readonly accessControlService: AccessControlService,
    private readonly fileWriterCandidates: FileWriterCandidatesClient,
    private readonly localModelSelection: LocalModelSelectionService | undefined,
    private readonly callProvider: ChatProviderCaller,
    private readonly renderer: FileRenderClient = new FileRenderClient(),
    private readonly tunables?: CachedSettingsReader,
  ) {}

  /** The routed intent's format first (ADR-218): the keyword list misses most languages. */
  private formatFor(
    context: AssembledContext,
    prompt: string,
    chosen: string | undefined,
  ): WriterFormatDecision {
    const intent = authoritativeTurnIntent(context.turnIntent);
    return decideWriterFormat({
      chosen,
      named: intent?.kind === 'FILE' ? intent.fileFormat : undefined,
      prompt,
      targetMaxWords: readChatSetting(
        this.tunables,
        chatSettingsRegistry.settings.writerFormatTargetMaxWords,
      ),
    });
  }

  async callFileGenerationService(
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings?: ThreadSettings,
    fileWriters?: FileContentCandidateOptions,
  ): Promise<LlmResponse> {
    this.logger.log(
      `callFileGenerationService: starting file generation writer=${fileWriters?.preferred ? `${fileWriters.preferred.provider}/${fileWriters.preferred.model}` : 'list'} localOnly=${String(fileWriters?.localOnly === true)}`,
    );
    const prompt = latestUserTurnText(context.threadMessages) ?? 'generate a file';
    const decision = this.formatFor(context, prompt, fileWriters?.format);
    if (decision.refused) {
      // Never a .txt in place of a type nothing here can write (ADR-315).
      this.logger.warn(`callFileGenerationService: cannot write format=${decision.named}`);
      return fileRefusalReply(
        prompt,
        'UNSUPPORTED_FORMAT',
        { format: decision.named },
        startTime,
        usedFallback,
      );
    }
    const { format } = decision;
    this.logger.debug(
      `callFileGenerationService: prompt length=${String(prompt.length)} format=${format}`,
    );
    // Checked before the model writes anything, so a refusal costs no tokens.
    const reservation = await this.accessControlService.reserveFeature(
      context.userId,
      'FILE_GENERATION',
      randomUUID(),
    );
    if (!reservation.allowed) {
      this.logger.warn(
        `callFileGenerationService: file allowance used user=${context.userId} used=${String(reservation.used)} limit=${String(reservation.limit)}`,
      );
      return fileLimitResponse(reservation, startTime, usedFallback);
    }
    let written: WrittenFile;
    try {
      written = await this.writeAndRender(
        context,
        prompt,
        format,
        startTime,
        usedFallback,
        threadSettings,
        fileWriters,
      );
    } catch (error) {
      await this.accessControlService.settleFeature(reservation.reservationId, 'RELEASE');
      throw error;
    }
    if (!written.made) {
      await this.accessControlService.settleFeature(reservation.reservationId, 'RELEASE');
      return written.response;
    }
    await this.accessControlService.settleFeature(reservation.reservationId, 'CONSUME');
    const { generationId } = written;
    const latencyMs = Date.now() - startTime;
    this.logger.log(
      `callFileGenerationService: completed format=${format} generationId=${generationId} latencyMs=${String(latencyMs)}`,
    );
    return {
      content: `Generating ${format.toLowerCase()} file...${formatNote(prompt, decision)}`,
      provider: FILE_GENERATION_PROVIDER,
      model: 'auto',
      latencyMs,
      finishReason: 'stop',
      usedFallback: written.usedFallback,
      fileGenerationId: generationId,
    };
  }

  // Has the writer produce the text and hands it over. `made: false` means no file exists.
  private async writeAndRender(
    context: AssembledContext,
    prompt: string,
    format: string,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    fileWriters: FileContentCandidateOptions | undefined,
  ): Promise<WrittenFile> {
    const { contentResponse, contentFallbackUsed } = await this.runFileContentPhase(
      context,
      format,
      startTime,
      usedFallback,
      threadSettings,
      fileWriters,
    );
    const fellBack = usedFallback || contentFallbackUsed;
    if (contentResponse.finishReason === 'cancelled') {
      // Stopped while the text was written: no file is made and the allowance goes back.
      return { made: false, response: cancelledFileReply(startTime, fellBack) };
    }
    const fileContent = unwrapWholeCodeFence(stripWriterReasoning(contentResponse.content), format);
    const reason = writerRefusalReason(fileContent);
    // Reasoning with no answer after it is an empty result, whatever its length.
    const answered = splitBufferedReasoning(contentResponse.content).content;
    if (reason !== null || answered.trim() === '' || isEmptyOrPromptEcho(fileContent, prompt)) {
      // Nothing real was written: no file, and the reply says why.
      this.logger.warn(`writeAndRender: no real content format=${format}`);
      const response = fileRefusalReply(
        prompt,
        reason ? 'CANNOT_WRITE' : 'NO_CONTENT',
        { reason: reason ?? '' },
        startTime,
        fellBack,
      );
      return { made: false, response };
    }
    const generationId = await this.renderer.generate({
      prompt,
      content: fileContent,
      format,
      provider: contentResponse.provider,
      model: contentResponse.model,
      userId: context.userId,
    });
    return { made: true, generationId, usedFallback: fellBack };
  }

  private async runFileContentPhase(
    context: AssembledContext,
    format: string,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    fileWriters: FileContentCandidateOptions | undefined,
  ): Promise<{ contentResponse: LlmResponse; contentFallbackUsed: boolean }> {
    const fileExecutionOptions = buildFileGenerationExecutionOptions(threadSettings);
    const fileContext: AssembledContext = {
      ...context,
      systemPrompt: fileWriterSystemPrompt(format),
      memories: fileWriterMemories(context.memories, format),
    };
    const contentCandidates = await this.buildFileContentProviderCandidates(fileWriters);
    let contentResponse: LlmResponse | null = null;
    let contentFallbackUsed = false;
    let lastContentError: unknown = null;
    for (let index = 0; index < contentCandidates.length; index++) {
      const candidate = contentCandidates.at(index);
      if (!candidate) continue;
      this.logger.debug(
        `runFileContentPhase: trying content provider ${String(index + 1)}/${String(contentCandidates.length)} - ${candidate.provider}/${candidate.model}`,
      );
      try {
        contentResponse = await this.callProvider(
          candidate.provider,
          candidate.model,
          fileContext,
          startTime,
          usedFallback || index > 0,
          threadSettings,
          'AUTO',
          fileExecutionOptions,
          TokenLedgerContext.FILE_GENERATION,
          { surface: PaygSurface.FILE_GENERATION, workflow: PAYG_WORKFLOW_FILE_CONTENT },
        );
        contentFallbackUsed = index > 0;
        break;
      } catch (error: unknown) {
        // Refusing for lack of credit is not a provider fault, and the next
        // candidate will be refused for exactly the same reason. Trying all of
        // them turns one 402 into N pointless round-trips and buries the real
        // cause behind whichever candidate happened to be last.
        if (isPaygRefusal(error)) {
          throw error;
        }
        lastContentError = error;
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        this.logger.warn(
          `runFileContentPhase: content provider ${candidate.provider}/${candidate.model} failed: ${errorMessage}`,
        );
      }
    }
    if (contentResponse === null) {
      throw (
        lastContentError ??
        new BusinessException(
          'No file content provider could generate the requested file',
          'FILE_GENERATION_CONTENT_FAILED',
        )
      );
    }
    return { contentResponse, contentFallbackUsed };
  }

  /**
   * Who writes the file: the admin's FILE_WRITER models first (Smart Router,
   * Assistant models), then any local file model. No hard-coded providers:
   * those failed the exposure gate whenever the admin had not exposed them.
   */
  /** The model that would write a file now: it also reads an oversized file for a file request (ADR-312). */
  async firstFileWriter(): Promise<FileContentCandidate | undefined> {
    return (await this.buildFileContentProviderCandidates())[0];
  }

  private async buildFileContentProviderCandidates(
    fileWriters: FileContentCandidateOptions = {},
  ): Promise<FileContentCandidate[]> {
    const [admin, local] = await Promise.all([
      fileWriters.localOnly === true ? Promise.resolve([]) : this.fileWriterCandidates.resolve(),
      this.localModelSelection?.resolveModelList(3, LocalModelRole.LOCAL_FILE_GENERATION) ??
        Promise.resolve([]),
    ]);
    return toFileContentCandidates(admin, local, fileWriters);
  }
}
