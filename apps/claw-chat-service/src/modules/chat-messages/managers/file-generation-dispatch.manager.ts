import { latestUserTurnText } from '../utilities/quoted-turn.utility';
import { isEmptyOrPromptEcho } from '@claw/shared-utilities';
import { HttpStatus, type Logger } from '@nestjs/common';
import { type CachedSettingsReader } from '@claw/shared-settings';
import {
  BillingErrorCode,
  LocalModelRole,
  PaygSurface,
  TokenLedgerContext,
} from '@claw/shared-types';
import { BusinessException } from '../../../common/errors';
import { FILE_GENERATION_PROVIDER } from '../../../common/constants';
import type { LlmResponse, ThreadSettings } from '../types/execution.types';
import type { AssembledContext } from '../types/context.types';
import { type LocalModelSelectionService } from '../services/local-model-selection.service';
import { type AccessControlService } from '../services/access-control.service';
import { type StreamCancellationService } from '../services/stream-cancellation.service';
import { PAYG_WORKFLOW_FILE_CONTENT } from '../constants/payg.constants';
import { type FileWriterCandidatesClient } from '../clients/file-writer-candidates.client';
import type {
  FileContentCandidate,
  FileContentCandidateOptions,
  WriterJob,
} from '../types/file-writer.types';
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
import { isWriterDecline } from '../utilities/writer-decline.utility';
import { decideWriterFormat, writerRefusalReason } from '../utilities/writer-format.utility';
import type { WriterFormatDecision, WrittenFile } from '../types/link-file-turn.types';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import type { ChatProviderCaller } from '../types/chat-execution-collaborators.types';
import type { ChatMessage } from '../../../generated/prisma';
import type { ConfirmationLocale } from '../types/save-to-context.types';
import type { FileHold, FileRenderBody, FileSlot } from '../types/file-render.types';
import { fileSlotOf, holdFile, startRender } from '../utilities/file-allowance.utility';
import { writerCallId } from '../utilities/file-try-charge.utility';
import { isOurFaultEnd, thrownTryEnd } from '../utilities/file-try-end.utility';
import { withRefundNotice } from '../utilities/file-try-refund-notice.utility';
import {
  continuationOf,
  isCutFile,
  joinWritten,
  withWholeSources,
  writtenPart,
} from '../utilities/written-content.utility';
import { LONG_OUTPUT_MAX_ROUNDS } from '../constants/long-input.constants';
import { linkReplyLocale } from '../utilities/link-file-reply.utility';
import { FileLibraryClient } from '../../file-turn/clients/file-library.client';
import { FileTransformClient } from '../../file-turn/clients/file-transform.client';
import { RenderedFileClient } from '../../file-turn/clients/rendered-file.client';
import { RENDER_PROMPT_MAX_CHARS } from '../../file-turn/constants/file-turn.constants';
import { FileGenerationKind } from '../../file-turn/enums/file-generation-kind.enum';
import type { WrittenFileServices } from '../../file-turn/types/file-route.types';
import { WrittenFileManager } from '../../file-turn/managers/written-file.manager';
import { routeText } from '../../file-turn/utilities/file-route-reply.utility';
import { fileTurnText } from '../../file-turn/utilities/file-turn-reply.utility';
import {
  continueProjectPrompt,
  missingProjectFiles,
  readProjectDraft,
} from '../../file-turn/utilities/project-writing.utility';
import {
  isUnreadableJson,
  jsonIn,
  renderPartsOf,
  writerBrief,
  writerMessages,
  writesJson,
} from '../../file-turn/utilities/writer-brief.utility';

/**
 * The FILE_GENERATION lane: takes one file from the allowance, has a writer model
 * produce the text through the billed chokepoint, then hands it to file-generation-service.
 */
export class FileGenerationDispatchManager {
  private readonly writtenFiles: WrittenFileManager;

  constructor(
    private readonly logger: Logger,
    private readonly accessControlService: AccessControlService,
    private readonly fileWriterCandidates: FileWriterCandidatesClient,
    private readonly localModelSelection: LocalModelSelectionService | undefined,
    private readonly callProvider: ChatProviderCaller,
    private readonly renderer: FileRenderClient = new FileRenderClient(),
    private readonly tunables?: CachedSettingsReader,
    transforms: WrittenFileServices['transforms'] = new FileTransformClient(),
    // Absent: a conversion of written text cannot be stopped from here.
    cancellation?: StreamCancellationService,
    rendered: Pick<RenderedFileClient, 'wait'> = new RenderedFileClient(),
    library: WrittenFileServices['library'] = new FileLibraryClient(),
  ) {
    const services = { transforms, renderer, rendered, library };
    this.writtenFiles = new WrittenFileManager(logger, services, tunables, cancellation);
  }

  /** The planned file's own, else the routed intent's (ADR-218): the keyword list misses most languages. */
  private formatFor(
    context: AssembledContext,
    prompt: string,
    fileWriters: FileContentCandidateOptions | undefined,
  ): WriterFormatDecision {
    if (context.fileWork !== undefined) {
      return { refused: false, format: context.fileWork.format };
    }
    const intent = authoritativeTurnIntent(context.turnIntent);
    return decideWriterFormat({
      chosen: fileWriters?.format,
      named: intent?.kind === 'FILE' ? intent.fileFormat : undefined,
      prompt,
      targetMaxWords: readChatSetting(
        this.tunables,
        chatSettingsRegistry.settings.writerFormatTargetMaxWords,
      ),
    });
  }

  async callFileGenerationService(
    given: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings?: ThreadSettings,
    fileWriters?: FileContentCandidateOptions,
  ): Promise<LlmResponse> {
    const { preferred, localOnly } = { ...fileWriters };
    this.logger.log(
      `callFileGenerationService: starting writer=${String(preferred?.model)} localOnly=${String(localOnly === true)}`,
    );
    const whole = withWholeSources(given);
    if ('cut' in whole) {
      // Said before a slot is taken or a token is spent.
      const { locale } = given.fileWork ?? this.turnOf(given);
      return this.notice(routeText('sourceCut', locale, { name: whole.cut }), startTime);
    }
    const { context } = whole;
    const { fileWork: work } = context;
    const prompt = this.promptOf(context);
    const decision = this.formatFor(context, prompt, fileWriters);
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
    const slot = fileSlotOf(this.turnOf(context).latest, work?.operationIndex);
    const held = await this.hold(context, slot, startTime, usedFallback);
    if ('response' in held) {
      return held.response;
    }
    const written =
      'generationId' in held
        ? { made: true as const, generationId: held.generationId, usedFallback }
        : await this.writeUnder(held.hold, context, {
            threadId: this.turnOf(context).latest?.threadId ?? '',
            prompt,
            format,
            startTime,
            usedFallback,
            threadSettings,
            fileWriters,
            slot,
            hold: held.hold,
          });
    if (!written.made) {
      return written.response;
    }
    // Not consumed here: file-generation-service does that once a verified file exists.
    const { generationId } = written;
    this.logger.log(
      `callFileGenerationService: completed format=${format} generationId=${generationId} latencyMs=${String(Date.now() - startTime)}`,
    );
    const content =
      work === undefined
        ? `Generating ${format.toLowerCase()} file...${formatNote(prompt, decision)}`
        : [fileTurnText('making', work.locale, { format }), ...work.notes].join(' ');
    return {
      ...this.notice(content, startTime),
      usedFallback: written.usedFallback,
      fileGenerationId: generationId,
    };
  }

  /**
   * Checked before the model writes anything, so a refusal costs no tokens. The key names this file
   * of this turn, so a redelivered turn neither makes nor counts it twice.
   */
  private async hold(
    context: AssembledContext,
    slot: FileSlot,
    startTime: number,
    usedFallback: boolean,
  ): Promise<{ response: LlmResponse } | { generationId: string } | { hold: FileHold }> {
    const { userId, fileWork: work } = context;
    const locale = work?.locale ?? this.turnOf(context).locale;
    const answer = await holdFile(this.accessControlService, this.renderer, {
      userId,
      feature: 'FILE_GENERATION',
      slot,
      locale,
    });
    if (answer.state === 'LIMIT') {
      const { refusal } = answer;
      this.logger.warn(
        `hold: file allowance used user=${userId} used=${String(refusal.used)} limit=${String(refusal.limit)}`,
      );
      return { response: fileLimitResponse(refusal, startTime, usedFallback) };
    }
    if (answer.state === 'GONE') {
      const kept =
        work === undefined
          ? null
          : await this.writtenFiles.finishedBefore(userId, { slot, startTime, work });
      if (kept !== null) {
        return { response: kept };
      }
      this.logger.warn('hold: repeated turn, its file is gone');
      return { response: this.notice(fileTurnText('notFinished', locale), startTime) };
    }
    if (answer.state === 'MADE') {
      this.logger.log(`hold: repeated turn, its file exists generationId=${answer.generationId}`);
      return { generationId: answer.generationId };
    }
    return { hold: answer.hold };
  }

  /** Whatever happens to the writing, the slot is either passed on with the job or given back. */
  private async writeUnder(
    hold: FileHold,
    context: AssembledContext,
    job: WriterJob,
  ): Promise<WrittenFile> {
    try {
      const written = await this.writeAndRender(context, job);
      if (!written.made && written.release !== null) {
        await hold.release(written.release, written.releaseCode);
        // Our fault and nothing delivered: what the try cost is given back, and the reply says so once it is recorded.
        return isOurFaultEnd(written.release, written.releaseCode) && hold.reservationId !== null
          ? await withRefundNotice(
              this.accessControlService,
              written,
              {
                userId: context.userId,
                locale: context.fileWork?.locale ?? this.turnOf(context).locale,
              },
              job.slot,
            )
          : written;
      }
      return written;
    } catch (error) {
      await hold.release(undefined, thrownTryEnd(error));
      throw error;
    } finally {
      hold.stopLease();
    }
  }

  private promptOf({ fileWork, threadMessages }: AssembledContext): string {
    return fileWork?.request ?? latestUserTurnText(threadMessages) ?? 'generate a file';
  }

  private turnOf(context: AssembledContext): {
    latest: ChatMessage | undefined;
    locale: ConfirmationLocale;
  } {
    const latest = [...context.threadMessages].reverse().find((row) => row.role === 'USER');
    return { latest, locale: linkReplyLocale(undefined, latest?.content ?? '') };
  }

  private notice(content: string, startTime: number): LlmResponse {
    return {
      content,
      provider: FILE_GENERATION_PROVIDER,
      model: 'auto',
      latencyMs: Date.now() - startTime,
      finishReason: 'stop',
      usedFallback: false,
    };
  }

  // Has the writer produce the text and hands it over. `made: false` means no job was started.
  private async writeAndRender(context: AssembledContext, job: WriterJob): Promise<WrittenFile> {
    const { fileWork: work } = context;
    const { format, startTime } = job;
    const needsJson = work !== undefined && writesJson(work);
    const answer = needsJson
      ? await this.writeJson(context, job)
      : await this.writeToTheEnd(context, job);
    const { contentResponse } = answer;
    const fellBack = job.usedFallback || answer.contentFallbackUsed;
    const stopped = (): WrittenFile => ({
      made: false,
      response: cancelledFileReply(
        startTime,
        fellBack,
        work?.locale ?? this.turnOf(context).locale,
      ),
      release: 'CANCELLED',
    });
    if (contentResponse.finishReason === 'cancelled') {
      // Stopped while the text was written: no file is made and the allowance goes back.
      return stopped();
    }
    const fileContent = unwrapWholeCodeFence(stripWriterReasoning(contentResponse.content), format);
    const spec = needsJson ? jsonIn(fileContent) : fileContent;
    const unusable = this.unusable(context, job, { ...answer, fileContent, fellBack });
    if (unusable !== null || spec === null) {
      return unusable ?? this.nothingWritten(job, fellBack);
    }
    const converted =
      work === undefined ? null : await this.writtenFiles.convert(context.userId, work, spec, job);
    if (converted !== null) {
      // file-service counted or gave back the slot it was handed.
      return { made: false, response: converted, release: null };
    }
    const body = await this.renderBody(context, job, spec, contentResponse);
    if (body === null) {
      return stopped();
    }
    if (work?.finish !== undefined) {
      const response = await this.writtenFiles.renderAndFinish(work, work.finish, body, job);
      return { made: false, response, release: null };
    }
    const generationId = await startRender(this.renderer, body, {
      feature: 'FILE_GENERATION',
      hold: job.hold,
    });
    return generationId === null
      ? this.rendererAway(context, startTime)
      : { made: true, generationId, usedFallback: fellBack };
  }

  /** A model that added words or broke the JSON usually gets it right when asked again, once. */
  private async writeJson(
    context: AssembledContext,
    job: WriterJob,
  ): ReturnType<FileGenerationDispatchManager['writeToTheEnd']> {
    const answer = await this.writeToTheEnd(context, job);
    const { contentResponse } = answer;
    if (contentResponse.finishReason === 'cancelled' || !isUnreadableJson(contentResponse)) {
      return answer;
    }
    this.logger.warn(`writeJson: not JSON, asking again format=${job.format}`);
    return this.writeToTheEnd(context, job);
  }

  /** Why the answer of a writer that was not stopped is no file: nothing real, or cut in the middle. */
  private unusable(
    context: AssembledContext,
    job: WriterJob,
    written: { contentResponse: LlmResponse; fileContent: string; fellBack: boolean },
  ): WrittenFile | null {
    const { contentResponse, fellBack, fileContent } = written;
    const reason = writerRefusalReason(fileContent);
    if (reason === null && isWriterDecline(fileContent, job.prompt)) {
      return this.declined(contentResponse, fileContent, fellBack);
    }
    // Reasoning with no answer after it is an empty result, whatever its length.
    const answered = splitBufferedReasoning(contentResponse.content).content;
    if (reason !== null || answered.trim() === '' || isEmptyOrPromptEcho(fileContent, job.prompt)) {
      return this.nothingWritten(job, fellBack, reason);
    }
    if (!isCutFile(contentResponse) || this.endsByItself(context, contentResponse)) {
      return null;
    }
    this.logger.warn(`unusable: cut by the length limit format=${job.format}`);
    const { locale } = context.fileWork ?? this.turnOf(context);
    const response = this.notice(routeText('tooLong', locale), job.startTime);
    return { made: false, response, release: 'HANDED_OVER', releaseCode: 'TOO_LONG' };
  }

  /**
   * The writer answered with a refusal or an apology instead of content: shown as the chat text it
   * is, in the writer's own words and language. No file is made and the place goes back.
   */
  private declined(contentResponse: LlmResponse, refusal: string, fellBack: boolean): WrittenFile {
    this.logger.warn('declined: the writer refused, shown as chat text and no file is made');
    const response = { ...contentResponse, content: refusal.trim(), usedFallback: fellBack };
    // The user was given the writer's own answer: that is what the tokens bought, so they are kept (ADR-319).
    return { made: false, response, release: 'HANDED_OVER', releaseCode: 'WRITER_DECLINED' };
  }

  /** Nothing real was written: no file, and the reply says why. */
  private nothingWritten(
    { format, prompt, startTime }: WriterJob,
    fellBack: boolean,
    reason: string | null = null,
  ): WrittenFile {
    this.logger.warn(`nothingWritten: no real content format=${format}`);
    const response = fileRefusalReply(
      prompt,
      reason === null ? 'NO_CONTENT' : 'CANNOT_WRITE',
      { reason: reason ?? '' },
      startTime,
      fellBack,
    );
    // The model we chose returned nothing usable: ours, so the tokens go back (ADR-319).
    return {
      made: false,
      response,
      release: 'HANDED_OVER',
      releaseCode: reason === null ? 'NO_CONTENT' : 'CANNOT_WRITE',
    };
  }

  /**
   * A text stopped by the length limit is asked for again from where it stopped (ADR-231), so a long
   * file comes out whole. One that is still cut after that is never made.
   */
  private async writeToTheEnd(
    context: AssembledContext,
    job: WriterJob,
  ): Promise<{ contentResponse: LlmResponse; contentFallbackUsed: boolean }> {
    const { latest } = this.turnOf(context);
    let { contentResponse, contentFallbackUsed } = await this.runFileContentPhase(context, job);
    for (let round = 1; round <= LONG_OUTPUT_MAX_ROUNDS; round += 1) {
      const isDone = !isCutFile(contentResponse) || this.endsByItself(context, contentResponse);
      if (isDone || latest === undefined) {
        break;
      }
      const written = writtenPart(contentResponse);
      const more = await this.runFileContentPhase(continuationOf(context, latest, written), job);
      if (more.contentResponse.finishReason === 'cancelled') {
        return { ...more, contentFallbackUsed };
      }
      if (stripWriterReasoning(more.contentResponse.content).trim() === '') {
        break;
      }
      contentResponse = joinWritten(contentResponse, more.contentResponse);
      contentFallbackUsed ||= more.contentFallbackUsed;
      this.logger.log(
        `writeToTheEnd: format=${job.format} round=${String(round)} chars=${String(contentResponse.content.length)}`,
      );
    }
    return { contentResponse, contentFallbackUsed };
  }

  /** A project with a plan asks for its missing files by name. */
  private endsByItself({ fileWork }: AssembledContext, { content }: LlmResponse): boolean {
    return (
      fileWork?.kind === FileGenerationKind.PROJECT &&
      readProjectDraft(stripWriterReasoning(content)) !== null
    );
  }

  /** Null when Stop was pressed while the rest of a project was written. */
  private async renderBody(
    context: AssembledContext,
    job: WriterJob,
    content: string,
    writer: LlmResponse,
  ): Promise<FileRenderBody | null> {
    const { fileWork: work, userId } = context;
    const isProject = work?.kind === FileGenerationKind.PROJECT;
    const project = isProject ? await this.finishProject(context, job, content) : null;
    if (project === undefined) {
      return null;
    }
    return {
      prompt: job.prompt.slice(0, RENDER_PROMPT_MAX_CHARS),
      content,
      format: job.format,
      provider: writer.provider,
      model: writer.model,
      userId,
      ...(work === undefined ? {} : renderPartsOf(work)),
      // No plan in the answer: it is laid out as a ZIP of its code blocks, as it always was.
      ...(isProject && project === null ? { kind: FileGenerationKind.DOCUMENT } : {}),
      ...project,
    };
  }

  /** The text is written and no one is there to lay it out: ours to repair, so it is not a failed try. */
  private rendererAway(context: AssembledContext, startTime: number): WrittenFile {
    this.logger.error('rendererAway: file-generation-service did not accept the file');
    const { locale } = context.fileWork ?? this.turnOf(context);
    const response = this.notice(fileTurnText('unavailable', locale), startTime);
    return { made: false, response, release: 'BUSY' };
  }

  /** Asks for the files the plan names and the answers so far do not hold, a few times at most. Undefined: stopped. */
  private async finishProject(
    context: AssembledContext,
    job: WriterJob,
    answer: string,
  ): Promise<{ content: string; project: { batches: string[] } } | null | undefined> {
    const draft = readProjectDraft(answer);
    if (draft === null || (draft.files.length > 0 && draft.batch === '')) {
      return null;
    }
    const batches = [draft.batch].filter((batch) => batch !== '');
    const rounds = readChatSetting(
      this.tunables,
      chatSettingsRegistry.settings.projectWriterMaxRounds,
    );
    let missing = missingProjectFiles(draft.files, batches);
    for (let round = 1; round < rounds && missing.length > 0; round += 1) {
      const systemPrompt = continueProjectPrompt(draft.manifest, missing);
      const { contentResponse } = await this.runFileContentPhase(context, job, systemPrompt);
      const more = stripWriterReasoning(contentResponse.content);
      const left = missingProjectFiles(missing, [more]);
      if (contentResponse.finishReason === 'cancelled') {
        return undefined;
      }
      if (left.length === missing.length) {
        break;
      }
      batches.push(more);
      missing = left;
    }
    this.logger.log(
      `finishProject: files=${String(draft.files.length)} batches=${String(batches.length)} missing=${String(missing.length)}`,
    );
    return { content: draft.manifest, project: { batches } };
  }

  private async runFileContentPhase(
    context: AssembledContext,
    job: WriterJob,
    systemPrompt?: string,
  ): Promise<{ contentResponse: LlmResponse; contentFallbackUsed: boolean }> {
    const { format, startTime, usedFallback, threadSettings, fileWriters } = job;
    const { fileWork: work } = context;
    const document = fileWriterSystemPrompt(format);
    const fileExecutionOptions = buildFileGenerationExecutionOptions(threadSettings);
    const fileContext: AssembledContext = {
      ...context,
      writesFile: true,
      threadMessages: writerMessages(context.threadMessages, work),
      systemPrompt:
        systemPrompt ?? (work === undefined ? document : writerBrief(work, document, new Date())),
      // A saved "end every reply with X" breaks a file that a program reads.
      memories: fileWriterMemories(
        context.memories,
        work !== undefined && writesJson(work) ? 'JSON' : format,
      ),
    };
    const contentCandidates = await this.writersFor(context.userId, fileWriters);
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
          {
            surface: PaygSurface.FILE_GENERATION,
            workflow: PAYG_WORKFLOW_FILE_CONTENT,
            // Named by the try, so the tokens of this call can be given back if no file comes out (ADR-319).
            requestId: writerCallId(job.slot, job.slot.operationIndex),
          },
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

  /** The model that would write a file now: it also reads an oversized file for a file request (ADR-312). */
  async firstFileWriter(userId: string): Promise<FileContentCandidate | undefined> {
    return (await this.fileWriters(userId))[0];
  }

  /** Every model that may write now for this user, in the admin's order. */
  async fileWriters(
    userId: string,
    options: FileContentCandidateOptions = {},
  ): Promise<FileContentCandidate[]> {
    const { preferred } = options;
    const candidates = await this.buildFileContentProviderCandidates(options);
    // The user's own pick passed the send gate. The others are the platform's choice, which routing never saw.
    const isPick = ({ provider, model }: FileContentCandidate): boolean =>
      provider === preferred?.provider && model === preferred.model;
    const automatic = await this.accessControlService.allowedAutomaticModels(
      userId,
      candidates.filter((candidate) => !isPick(candidate)),
    );
    return candidates.filter((candidate) => isPick(candidate) || automatic.includes(candidate));
  }

  /** The writers of one file. Refuses when writers exist but the plan includes none of them. */
  private async writersFor(
    userId: string,
    options: FileContentCandidateOptions | undefined,
  ): Promise<FileContentCandidate[]> {
    const writers = await this.fileWriters(userId, options);
    if (
      writers.length === 0 &&
      (await this.buildFileContentProviderCandidates(options)).length > 0
    ) {
      throw new BusinessException(
        'No model that can write this file is available on your plan',
        BillingErrorCode.MODEL_NOT_ALLOWED_FOR_PLAN,
        HttpStatus.FORBIDDEN,
      );
    }
    return writers;
  }

  /**
   * Who writes the file: the admin's FILE_WRITER models first (Smart Router,
   * Assistant models), then any local file model. No hard-coded providers:
   * those failed the exposure gate whenever the admin had not exposed them.
   */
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
