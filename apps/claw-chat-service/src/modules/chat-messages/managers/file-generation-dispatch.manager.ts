import { latestUserTurnText } from '../utilities/quoted-turn.utility';
import { type Logger } from '@nestjs/common';
import { LocalModelRole, PaygSurface, TokenLedgerContext } from '@claw/shared-types';
import { randomUUID } from 'node:crypto';
import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import { BusinessException } from '../../../common/errors';
import { FILE_GENERATION_PROVIDER } from '../../../common/constants';
import type { FileGenerateResponse, LlmResponse, ThreadSettings } from '../types/execution.types';
import type { AssembledContext } from '../types/context.types';
import { type LocalModelSelectionService } from '../services/local-model-selection.service';
import { type AccessControlService } from '../services/access-control.service';
import { PAYG_WORKFLOW_FILE_CONTENT } from '../constants/payg.constants';
import { type FileWriterCandidatesClient } from '../clients/file-writer-candidates.client';
import type { FileContentCandidate, FileContentCandidateOptions } from '../types/file-writer.types';
import {
  detectRequestedFileFormat,
  fileLimitResponse,
  fileWriterMemories,
  fileWriterSystemPrompt,
  unwrapWholeCodeFence,
} from '../utilities/file-format.utility';
import { stripWriterReasoning, toFileContentCandidates } from '../utilities/file-writer.utility';
import { buildFileGenerationExecutionOptions } from '../utilities/execution-options.utility';
import { isPaygRefusal } from '../utilities/payg-refusal.utility';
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
  ) {}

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
    // The routed intent's format first (ADR-218): the keyword list misses most languages.
    const format = fileWriters?.format ?? detectRequestedFileFormat(prompt);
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
    let contentResponse: LlmResponse;
    let contentFallbackUsed: boolean;
    let generationId: string;
    try {
      ({ contentResponse, contentFallbackUsed } = await this.runFileContentPhase(
        context,
        format,
        startTime,
        usedFallback,
        threadSettings,
        fileWriters,
      ));
      if (contentResponse.finishReason === 'cancelled') {
        // Stopped while the text was written: no file is made and the allowance goes back.
        await this.accessControlService.settleFeature(reservation.reservationId, 'RELEASE');
        return {
          content: '',
          provider: FILE_GENERATION_PROVIDER,
          model: 'auto',
          latencyMs: Date.now() - startTime,
          finishReason: 'cancelled',
          usedFallback: usedFallback || contentFallbackUsed,
        };
      }
      const fileContent = unwrapWholeCodeFence(
        stripWriterReasoning(contentResponse.content),
        format,
      );
      generationId = await this.dispatchFileGeneration(
        prompt,
        fileContent,
        format,
        contentResponse,
        context.userId,
      );
    } catch (error) {
      await this.accessControlService.settleFeature(reservation.reservationId, 'RELEASE');
      throw error;
    }
    await this.accessControlService.settleFeature(reservation.reservationId, 'CONSUME');
    const latencyMs = Date.now() - startTime;
    this.logger.log(
      `callFileGenerationService: completed format=${format} generationId=${generationId} latencyMs=${String(latencyMs)}`,
    );
    return {
      content: `Generating ${format.toLowerCase()} file...`,
      provider: FILE_GENERATION_PROVIDER,
      model: 'auto',
      latencyMs,
      finishReason: 'stop',
      usedFallback: usedFallback || contentFallbackUsed,
      fileGenerationId: generationId,
    };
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

  private async dispatchFileGeneration(
    prompt: string,
    fileContent: string,
    format: string,
    contentResponse: LlmResponse,
    userId: string,
  ): Promise<string> {
    const config = AppConfig.get();
    const response = await httpRequest<FileGenerateResponse>({
      url: `${config.FILE_GENERATION_SERVICE_URL}/api/v1/internal/file-generations/generate`,
      method: 'POST',
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: {
        prompt,
        content: fileContent,
        format,
        provider: contentResponse.provider,
        model: contentResponse.model,
        userId,
      },
      timeoutMs: 30_000,
    });
    if (!response.ok) {
      this.logger.error(
        `dispatchFileGeneration: file-gen service returned error status=${String(response.status)}`,
      );
      throw new BusinessException(
        `File generation service returned status ${String(response.status)}`,
        'FILE_GENERATION_SERVICE_REQUEST_FAILED',
      );
    }
    return response.data.generationId;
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
