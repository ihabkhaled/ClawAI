import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  ArchiveResultCode,
  FileAction,
  FileErrorCode,
  type FileIntent,
  FileMissing,
  FilePasswordMode,
  FileRefusal,
  resolveFileFormat,
} from '@claw/shared-types';

import type { ChatMessage } from '../../../generated/prisma';
import { FileWorkFoundError } from '../../../common/errors';
import { ArchiveTurnManager } from '../../chat-messages/managers/archive-turn.manager';
import { LinkFileTurnManager } from '../../chat-messages/managers/link-file-turn.manager';
import type {
  ArchivedFile,
  ArchiveOperationResponse,
} from '../../chat-messages/types/archive-turn.types';
import { readPasswords } from '../../chat-messages/utilities/archive-password.utility';
import { openArchiveRequest } from '../../chat-messages/utilities/archive-request.utility';
import {
  askedForAPassword,
  lastArchiveResult,
} from '../../chat-messages/utilities/archive-turn.utility';
import { PluginInvokePort } from '../../chat-messages/clients/plugin-invoke.port';
import { fileSlotOf } from '../../chat-messages/utilities/file-allowance.utility';
import { PlatformFirstManager } from '../../chat-messages/managers/platform-first.manager';
import { bringsItsOwnSource } from '../../chat-messages/utilities/link-file-source.utility';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import {
  ASK_KEYS,
  FILE_LIBRARY_ACTIONS,
  FILE_TRANSFORM_ACTIONS,
  FILE_TURN_METADATA_KEY,
  OFFERED_CHOICES,
} from '../constants/file-turn.constants';
import { ConfirmQuestion } from '../enums/confirm-question.enum';
import { FilePendingKind } from '../enums/file-pending-kind.enum';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import type {
  FilePending,
  FileRef,
  FileTurn,
  FileTurnOutcome,
  FileTurnRequest,
} from '../types/file-turn.types';
import {
  archivedSources,
  outsideArchive,
  worksInsideArchive,
} from '../utilities/archived-source.utility';
import { asksWithAttachedApp } from '../utilities/asks-with-attached-app.utility';
import { latestUserMessage } from '../utilities/file-candidates.utility';
import {
  completePending,
  continuesPending,
  readConfirmation,
  takesAnOffer,
  withOfferedOps,
} from '../utilities/file-confirm.utility';
import { fileWorkProbe, runFileJob, startFileWork } from '../utilities/file-job.utility';
import { isArchiveStep, isOurs, mayBeLocked, textRef } from '../utilities/file-source.utility';
import { fileTurnLocale } from '../utilities/file-turn-locale.utility';
import { nothing, reply, sayOpened } from '../utilities/file-turn-outcome.utility';
import {
  failureText,
  fileTurnReply,
  fileTurnText,
  modelSentence,
} from '../utilities/file-turn-reply.utility';
import { openDelete, pendingOf } from '../utilities/file-turn-state.utility';
import { withSamePassword } from '../utilities/known-password.utility';
import { namesAttachedAppTool } from '../utilities/named-app-tool.utility';
import { packingFormats, withWholeUnpacking } from '../utilities/packed-again.utility';
import { askedPasswordOp, saysMoreThanAPassword } from '../utilities/password-answer.utility';
import { earlierPaste, pastedText } from '../utilities/pasted-material.utility';
import { lastAnswerText } from '../utilities/pasted-text.utility';
import { earlierSecrets, settlePasswords } from '../utilities/turn-secrets.utility';
import { FileDispatchManager } from './file-dispatch.manager';
import { FileLibraryManager } from './file-library.manager';
import { FileRefsManager } from './file-refs.manager';

/**
 * The one place a chat turn becomes file work, on every surface (rule 59). Routing's model reads the
 * request; this step answers what the last message asked, finds the sources and hands the job to the
 * service that does it. A turn whose reading is missing takes the archive and link steps as before.
 */
@Injectable()
export class FileTurnManager {
  private readonly logger = new Logger(FileTurnManager.name);

  constructor(
    private readonly archives: ArchiveTurnManager,
    private readonly links: LinkFileTurnManager,
    private readonly refs: FileRefsManager,
    private readonly dispatch: FileDispatchManager,
    private readonly library: FileLibraryManager,
    @Optional() private readonly tunables?: CachedSettingsReader,
    @Optional() private readonly platformFirst?: PlatformFirstManager,
    @Optional() private readonly plugins?: PluginInvokePort,
  ) {}

  /**
   * Whether `handle` would answer this turn, without making, fetching or changing anything: the look
   * ends where the work would start. Only a locked archive the model has to read is opened.
   */
  async claims(request: FileTurnRequest): Promise<boolean> {
    try {
      const outcome = await runFileJob(fileWorkProbe(), () => this.handle(request));
      return outcome.kind !== FileTurnOutcomeKind.NONE;
    } catch (error: unknown) {
      if (error instanceof FileWorkFoundError) {
        return true;
      }
      throw error;
    }
  }

  async handle(request: FileTurnRequest): Promise<FileTurnOutcome> {
    const latest = latestUserMessage(request.messages);
    if (latest === undefined) {
      return nothing([]);
    }
    const startedAt = Date.now();
    const answered = await this.answerToLast(request, latest, startedAt);
    if (answered !== null) {
      return answered;
    }
    const intent = request.turnIntent?.file;
    if (await this.belongsToAnApp(request, intent)) {
      return { kind: FileTurnOutcomeKind.NONE, fileIds: [], platformFirst: true };
    }
    if (intent === undefined) {
      return this.withoutReading(request);
    }
    if (
      askedForAPassword(lastArchiveResult(request.messages)) &&
      !(await this.isAnotherJob(request, latest, intent))
    ) {
      const archived = await this.archives.handle({ ...request, language: intent.language });
      if (archived !== null && (archived.reply !== null || archived.fileIds.length > 0)) {
        return archived.reply === null ? nothing(archived.fileIds) : reply(archived.reply);
      }
    }
    if (intent.action === FileAction.ANSWER_ONLY) {
      return this.readArchive(request);
    }
    const turn = await this.turnOf(request, latest, intent, startedAt);
    if (!isOurs(request, turn)) {
      return this.readArchive(request);
    }
    this.logger.log(
      `handle: thread=${request.threadId} action=${intent.action} formats=${intent.outputFormats.join(',')} sources=${intent.sources.join(',')}`,
    );
    return this.act(request, turn);
  }

  /** An attached app or one of its tools named by the user, or file work that is a connected platform's job. */
  private async belongsToAnApp(
    request: FileTurnRequest,
    intent: FileIntent | undefined,
  ): Promise<boolean> {
    return asksWithAttachedApp(request) || (await namesAttachedAppTool(this.plugins, request))
      ? true
      : intent !== undefined && (await this.platformFirst?.stepsAside(request, intent)) === true;
  }

  /** "and lock this one with ..." after "what is its password?": other work, not the answer. */
  private async isAnotherJob(
    { userId, messages }: FileTurnRequest,
    latest: ChatMessage,
    intent: FileIntent,
  ): Promise<boolean> {
    const asked = openArchiveRequest(messages)?.fileId;
    if (asked === undefined || intent.action === FileAction.ANSWER_ONLY) {
      return false;
    }
    const named = this.sourcesOf(intent, await this.refs.collect(userId, messages));
    return (
      named.length > 0 &&
      named.every((ref) => ref.fileId !== asked) &&
      (named.some((ref) => ref.handle.startsWith('ATT')) || saysMoreThanAPassword(latest.content))
    );
  }

  /** The message as the answer to a yes/no, a password or a question of the last reply. */
  private async answerToLast(
    request: FileTurnRequest,
    latest: ChatMessage,
    startedAt: number,
  ): Promise<FileTurnOutcome | null> {
    const { messages, userId, turnIntent } = request;
    const locale = fileTurnLocale(turnIntent?.file?.language, latest, messages);
    const open = openDelete(messages);
    const confirmed = readConfirmation(latest.content, ConfirmQuestion.DELETE);
    if (open !== null && confirmed !== null) {
      startFileWork();
      const { text } = await this.library.answerDelete(userId, open, confirmed, locale);
      return reply(fileTurnReply(text, startedAt));
    }
    const pending = pendingOf(messages);
    if (pending === null) {
      return null;
    }
    const turn = this.resumed(request, latest, pending, startedAt);
    if (pending.kind === FilePendingKind.RIGHTS) {
      const { outputFormats } = pending.intent;
      const mayCopy = readConfirmation(latest.content, ConfirmQuestion.RIGHTS, outputFormats);
      if (mayCopy === false) {
        return reply(fileTurnReply(fileTurnText('rightsNo', locale), startedAt));
      }
      if (mayCopy === null) {
        return null;
      }
      startFileWork();
      return this.dispatch.run({ ...turn, rightsConfirmed: true });
    }
    if (pending.kind === FilePendingKind.PASSWORD) {
      return confirmed === false ? null : this.withPassword(request, turn, latest);
    }
    // Everything a list can settle is settled here; a sentence is read by routing.
    const current = await this.refs.collect(userId, messages);
    const complete = completePending(pending, latest.content, current);
    return complete === null
      ? null
      : this.act(request, {
          ...turn,
          intent: complete.intent,
          sources: this.withWords(complete.sources, pending.request, complete.intent, request),
        });
  }

  /** The answer is the password that was asked for; one given before it stays as it is. */
  private async withPassword(
    request: FileTurnRequest,
    turn: FileTurn,
    latest: ChatMessage,
  ): Promise<FileTurnOutcome | null> {
    const { clear, hidden } = readPasswords(latest.content, true);
    const value = clear[0] ?? hidden[0];
    const asked = askedPasswordOp(turn);
    if (value === undefined || asked === undefined) {
      return null;
    }
    startFileWork();
    if (clear.length === 0 && asked.mode === FilePasswordMode.ADD) {
      // Several plain words may be a password or a remark: a file is never locked with a guess.
      return this.dispatch.askPassword(turn, 'quotePassword');
    }
    return this.carryOut(request, {
      ...turn,
      secrets: new Map([...turn.secrets, [asked.passwordRef, value]]),
      clearSecrets: new Set([...turn.clearSecrets, value]),
    });
  }

  /** The stored request, going on from this message. */
  private resumed(
    request: FileTurnRequest,
    latest: ChatMessage,
    pending: FilePending,
    startedAt: number,
  ): FileTurn {
    const { messages } = request;
    const { userMessageId, regenerateCounter } = fileSlotOf(latest);
    return {
      userId: request.userId,
      threadId: request.threadId,
      latest,
      messages,
      intent: { ...pending.intent, ambiguity: null },
      sources: this.withWords(pending.refs, pending.request, pending.intent, request),
      request: pending.request,
      locale: fileTurnLocale(pending.intent.language, latest, messages),
      ...earlierSecrets(messages, pending.request),
      reservation: { userMessageId, regenerateCounter },
      startedAt,
    };
  }

  /** Routing's reading with its handles turned into files, links and words. */
  private async turnOf(
    request: FileTurnRequest,
    latest: ChatMessage,
    read: FileIntent,
    startedAt: number,
  ): Promise<FileTurn> {
    const { userId, threadId, messages } = request;
    const known = await this.refs.collect(userId, messages);
    const pointed = this.sourcesOf(read, known);
    const intent = packingFormats(read, pointed);
    const named = withWholeUnpacking(pointed, known, intent, latest, messages);
    const isStored = named.some((ref) => ref.fileId !== undefined || ref.url !== undefined);
    const { words, ops, secrets, clearSecrets } = withSamePassword(
      settlePasswords(latest, intent, isStored, named.some(mayBeLocked)),
      latest,
      messages,
      intent.outputFormats,
    );
    const pending = pendingOf(messages);
    const open = pending !== null && continuesPending(pending, intent) ? pending.request : null;
    const isOffer = pending !== null && takesAnOffer(pending, intent);
    // The password of the first message goes on with its request; it was never stored.
    const given =
      open === null || secrets.size > 0
        ? { secrets, clearSecrets }
        : earlierSecrets(messages, open);
    // Text pasted with the first message is what the file is made of, not the words of the answer.
    const pasted =
      open !== null && pending?.intent.sources.includes('PASTE') === true ? open : words;
    const { userMessageId, regenerateCounter } = fileSlotOf(latest);
    return {
      userId,
      threadId,
      latest,
      messages,
      intent: { ...intent, ops: isOffer ? withOfferedOps(ops, pending) : ops },
      sources: this.withWords(named, pasted, intent, request),
      request: open === null ? words : `${open}\n${words}`,
      locale: fileTurnLocale(intent.language, latest, messages),
      ...given,
      reservation: { userMessageId, regenerateCounter },
      startedAt,
    };
  }

  /** Named, else attached now, else the newest file, else the newest link, else the last answer. */
  private sourcesOf(intent: FileIntent, known: readonly FileRef[]): FileRef[] {
    if (intent.sources.length > 0) {
      return intent.sources.flatMap((handle) => {
        const text = textRef(handle);
        return text === null ? known.filter((ref) => ref.handle === handle) : [text];
      });
    }
    if (!FILE_TRANSFORM_ACTIONS.has(intent.action)) {
      return [];
    }
    const attached = known.filter((ref) => ref.handle.startsWith('ATT'));
    if (attached.length > 0) {
      return attached;
    }
    const newest =
      known.find((ref) => ref.handle.startsWith('FILE')) ??
      known.find((ref) => ref.handle.startsWith('LINK'));
    return [newest ?? textRef('THREAD')].filter((ref) => ref !== undefined && ref !== null);
  }

  /**
   * PASTE and THREAD carry words; they are read again here and never stored with a question. Their
   * handles are ours, so an answer names them in the user's words.
   */
  private withWords(
    refs: readonly FileRef[],
    pasted: string,
    { outputFormats, language }: FileIntent,
    { messages }: FileTurnRequest,
  ): FileRef[] {
    const latest = latestUserMessage(messages);
    return refs.flatMap((ref) => {
      if (latest === undefined || (ref.handle !== 'PASTE' && ref.handle !== 'THREAD')) {
        return [ref];
      }
      const text =
        ref.handle === 'THREAD'
          ? lastAnswerText(messages, latest)
          : pastedText(pasted, outputFormats) || earlierPaste(messages, latest, outputFormats);
      const locale = fileTurnLocale(language, latest, messages);
      const name = fileTurnText(ref.handle === 'THREAD' ? 'lastAnswer' : 'pastedText', locale);
      return text.trim() === '' ? [] : [{ ...ref, name, text }];
    });
  }

  private async act(request: FileTurnRequest, turn: FileTurn): Promise<FileTurnOutcome> {
    const { intent, locale, startedAt } = turn;
    // An archive step may turn out to be a question the model answers: it says so itself.
    if (!isArchiveStep(turn)) {
      startFileWork();
    }
    if (intent.action === FileAction.REFUSE) {
      return this.refuse(turn);
    }
    if (turn.sources.some((ref) => ref.away === true)) {
      return reply(fileTurnReply(failureText(FileErrorCode.ENGINE_UNAVAILABLE, locale), startedAt));
    }
    if (intent.action === FileAction.ASK) {
      return this.askInModelWords(turn);
    }
    if (FILE_LIBRARY_ACTIONS.has(intent.action)) {
      return reply(await this.library.handle(turn));
    }
    if (FILE_TRANSFORM_ACTIONS.has(intent.action) && turn.sources.length === 0) {
      if (intent.sources.length > 0 && intent.sources.every((handle) => textRef(handle) !== null)) {
        // "make this a pdf" with nothing under it, or no answer in the chat yet.
        return this.dispatch.ask(turn, 'askContent', FileMissing.CONTENT);
      }
      return intent.sources.length > 0
        ? reply(fileTurnReply(failureText(FileErrorCode.SOURCE_MISSING, locale), startedAt))
        : this.dispatch.ask(turn, 'askSource', FileMissing.SOURCE);
    }
    return isArchiveStep(turn) ? this.archiveStep(request, turn) : this.carryOut(request, turn);
  }

  /** A file still inside an archive is taken out first; the request then goes on with it. */
  private async carryOut(request: FileTurnRequest, turn: FileTurn): Promise<FileTurnOutcome> {
    const { intent, sources } = turn;
    const [archive] = sources;
    if (archive?.fileId === undefined || !worksInsideArchive(turn)) {
      return this.dispatch.run(turn);
    }
    const step = { ...request, step: { fileId: archive.fileId, intent } };
    const secrets = [...turn.secrets.values()];
    const opened = await this.archives.contents(step, secrets);
    if (opened?.code === ArchiveResultCode.PASSWORD_REQUIRED) {
      return this.dispatch.askPassword(turn, 'askPassword');
    }
    if (opened?.code === ArchiveResultCode.WRONG_PASSWORD) {
      return this.dispatch.askPassword(turn, 'wrongPassword');
    }
    if (opened !== null && opened.code !== ArchiveResultCode.UNLOCKED) {
      return sayOpened(opened, archive.name, turn.startedAt, turn.locale);
    }
    return this.withEntries(turn, opened?.files ?? [], (only) =>
      this.archives.contents(step, secrets, only),
    );
  }

  /** The file or files inside that are meant: handed over, worked on, or asked about. */
  private async withEntries(
    turn: FileTurn,
    files: readonly ArchivedFile[],
    take: (only: string[]) => Promise<ArchiveOperationResponse | null>,
  ): Promise<FileTurnOutcome> {
    const { intent } = turn;
    const most = readChatSetting(this.tunables, chatSettingsRegistry.settings.fileTurnMaxItems);
    const found = archivedSources(turn, files, most);
    if (found?.kind === 'HAND_OVER') {
      const handed = await take(found.fileIds);
      return handed === null
        ? this.dispatch.run(turn)
        : sayOpened(handed, turn.sources[0]?.name ?? '', turn.startedAt, turn.locale);
    }
    if (found?.kind === 'CHOOSE') {
      const choices = found.names.slice(0, OFFERED_CHOICES);
      const ambiguity = { missing: FileMissing.SOURCE, choices };
      return this.dispatch.ask(
        { ...turn, intent: { ...intent, ambiguity } },
        'askSource',
        FileMissing.SOURCE,
      );
    }
    return this.dispatch.run(found === null ? turn : outsideArchive(turn, found.sources));
  }

  private async archiveStep(request: FileTurnRequest, turn: FileTurn): Promise<FileTurnOutcome> {
    const { intent, sources } = turn;
    const [{ fileId } = {}] = sources;
    const archived = await this.archives.handle({
      ...request,
      ...(fileId === undefined ? {} : { step: { fileId, intent } }),
    });
    if (archived !== null && archived.reply !== null) {
      return reply(archived.reply);
    }
    if (archived !== null && intent.outputFormats.length === 0) {
      return nothing(archived.fileIds);
    }
    startFileWork();
    return this.dispatch.run(turn);
  }

  /** The model's own question when it is one, else the platform's. */
  private askInModelWords(turn: FileTurn): FileTurnOutcome {
    const { intent } = turn;
    const missing = intent.ambiguity?.missing ?? FileMissing.CONTENT;
    const own = modelSentence(intent.reply);
    return this.dispatch.ask(
      turn,
      ASK_KEYS.get(missing) ?? 'askContent',
      missing,
      /[?？؟]$/u.test(own) ? own : '',
    );
  }

  private refuse(turn: FileTurn): FileTurnOutcome {
    const { intent, locale, startedAt } = turn;
    if (intent.refusal === FileRefusal.UNSUPPORTED) {
      const asked = intent.outputFormats.find((name) => resolveFileFormat(name) === null);
      if (asked !== undefined) {
        return this.dispatch.unsupported(turn, turn.sources[0], asked);
      }
    }
    const own = modelSentence(intent.reply);
    const key = intent.refusal === FileRefusal.PROTECTED_CONTENT ? 'protected' : 'refused';
    return reply(
      fileTurnReply(own === '' ? fileTurnText(key, locale) : own, startedAt, {
        [FILE_TURN_METADATA_KEY]: { refusal: intent.refusal },
      }),
    );
  }

  /** A turn that is not file work may still be about a locked archive the model has to read. */
  private async readArchive(
    request: FileTurnRequest,
    more: { withDelivered?: boolean } = {},
  ): Promise<FileTurnOutcome> {
    const language = request.turnIntent?.file?.language;
    const archived = await this.archives.handle({
      ...request,
      ...more,
      ...(language === undefined ? {} : { language }),
    });
    if (archived === null) {
      return nothing([]);
    }
    return archived.reply === null ? nothing(archived.fileIds) : reply(archived.reply);
  }

  /** Routing sent no reading of files: the steps of ADR-312 and ADR-315 decide for themselves. */
  private async withoutReading(request: FileTurnRequest): Promise<FileTurnOutcome> {
    const archived = await this.readArchive(request, { withDelivered: true });
    if (archived.kind !== FileTurnOutcomeKind.NONE) {
      return archived;
    }
    // Files the archive step read for the model are its turn, unless the message brings its own.
    if (archived.fileIds.length > 0 && !bringsItsOwnSource(request.messages)) {
      return archived;
    }
    const linked = await this.links.handle(request);
    return linked === null ? archived : reply(linked);
  }
}
