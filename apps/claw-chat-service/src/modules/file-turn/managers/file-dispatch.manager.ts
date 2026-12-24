import { Injectable, Logger } from '@nestjs/common';
import {
  type DeliverFileResponse,
  FileAction,
  FileEngineId,
  FileErrorCode,
  FileMissing,
  FilePasswordMode,
  LinkFileFormat,
  LinkFileResultCode,
  resolveFileFormat,
} from '@claw/shared-types';

import { DELIVERED_FILE_IDS_METADATA_KEY } from '../../chat-messages/constants/link-file.constants';
import { LinkFileTurnManager } from '../../chat-messages/managers/link-file-turn.manager';
import { AccessControlService } from '../../chat-messages/services/access-control.service';
import type { LinkFileReply } from '../../chat-messages/types/link-file-turn.types';
import { linkReplyText } from '../../chat-messages/utilities/link-file-reply.utility';
import { FileTransformClient } from '../clients/file-transform.client';
import { FALLBACK_OFFERS } from '../constants/file-route.constants';
import { FILE_TURN_METADATA_KEY, OFFERED_CHOICES } from '../constants/file-turn.constants';
import { FilePendingKind } from '../enums/file-pending-kind.enum';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import type { Engines, FilePlanAnswer } from '../types/file-plan.types';
import type { MadeAnswer, RouteAnswer } from '../types/file-route.types';
import type { FilePasswordKey, FileTurnReplyKey } from '../types/file-turn-reply.types';
import type { FilePlan, FileRef, FileTurn, FileTurnOutcome } from '../types/file-turn.types';
import { offeredFormats } from '../utilities/file-lane.utility';
import { makeFilePlan } from '../utilities/file-plan.utility';
import {
  actionOf,
  askedForAValue,
  fetchedRef,
  linkRequest,
  mayAlsoReword,
  namesAChange,
  opensArchive,
  storable,
  targetOf,
} from '../utilities/file-request.utility';
import {
  changesNote,
  formatName,
  opNames,
  refNames,
  routeText,
} from '../utilities/file-route-reply.utility';
import { rewords, routesFor, worksWhole } from '../utilities/file-route.utility';
import { reply, withNotes } from '../utilities/file-turn-outcome.utility';
import { withRefundedOutcome } from '../utilities/file-try-refund-outcome.utility';
import { fileTurnReply, fileTurnText, questionReply } from '../utilities/file-turn-reply.utility';
import { lostItsLock, withKnownPasswords } from '../utilities/known-password.utility';
import { opsAskingPassword } from '../utilities/password-answer.utility';
import { asFetched, directFormats, platformLinks } from '../utilities/platform-media.utility';
import { FileMakerManager } from './file-maker.manager';
import { PlatformFileManager } from './platform-file.manager';

/**
 * Carries out one request whose words have already been read. The capability matrix picks who does
 * it; nothing is claimed that a service did not report, and one short question is asked only when
 * something is really missing.
 */
@Injectable()
export class FileDispatchManager {
  private readonly logger = new Logger(FileDispatchManager.name);

  constructor(
    private readonly transforms: FileTransformClient,
    private readonly linkFiles: LinkFileTurnManager,
    private readonly platform: PlatformFileManager,
    private readonly maker: FileMakerManager,
    private readonly access: AccessControlService,
  ) {}

  /** ADR-319: a turn that ends with no file through our fault is refunded here, once, for every way in. */
  async run(turn: FileTurn): Promise<FileTurnOutcome> {
    return withRefundedOutcome(this.access, await this.route(turn), turn);
  }

  private async route(turn: FileTurn): Promise<FileTurnOutcome> {
    if (platformLinks(turn).length > 0 && turn.intent.action !== FileAction.CREATE) {
      return this.withPlatform(turn);
    }
    const hasLink = turn.sources.some((ref) => ref.url !== undefined && ref.platform !== true);
    return hasLink ? this.withLinks(turn) : this.carryOut(turn);
  }

  /** Asked and checked before anything is fetched; a trim or another type is done on what came. */
  private async withPlatform(turn: FileTurn): Promise<FileTurnOutcome> {
    const refused = directFormats(turn) === null ? await this.refusedBeforeFetch(turn) : null;
    if (refused !== null) {
      return refused;
    }
    const step = await this.platform.handle(turn);
    if (step.kind === 'REPLY') {
      return reply(step.reply);
    }
    const outcome = await this.run({ ...turn, sources: step.sources });
    return outcome.kind === FileTurnOutcomeKind.REPLY
      ? reply(await this.platform.finish(turn, step.files, outcome.reply))
      : outcome;
  }

  private async refusedBeforeFetch(turn: FileTurn): Promise<FileTurnOutcome | null> {
    const answer = makeFilePlan(asFetched(turn));
    if (answer.kind !== 'PLAN') {
      return this.unplanned(turn, answer);
    }
    const { plan } = answer;
    const engines = await this.engines();
    const { action } = turn.intent;
    const answers = plan.formats.map((format) => routesFor({ ...plan, action, format }, engines));
    const canMake = answers.some(({ routes }) => routes.length > 0);
    return canMake ? null : this.refuse(turn, plan, answers, engines);
  }

  /** One link and nothing to change is the ADR-315 step itself; else the bytes are fetched first. */
  private async withLinks(turn: FileTurn): Promise<FileTurnOutcome> {
    const [only] = turn.sources;
    const simple = only !== undefined && turn.sources.length === 1 ? linkRequest(turn, only) : null;
    if (simple !== null && only !== undefined) {
      const { format, resize } = simple;
      const { userId, locale, startedAt } = turn;
      const slot = { ...turn.reservation, operationIndex: 0 };
      const base = { userId, prompt: turn.request, locale, startedAt, slot, fromEarlier: false };
      return reply(await this.linkFiles.deliver({ ...base, format }, { url: only.url }, resize));
    }
    const wanted =
      turn.intent.action === FileAction.CREATE ? LinkFileFormat.MD : LinkFileFormat.ORIGINAL;
    const fetched: FileRef[] = [];
    for (const ref of turn.sources) {
      if (ref.url === undefined || ref.platform === true) {
        fetched.push(ref);
        continue;
      }
      const result = await this.linkFiles.fetch(turn.userId, wanted, { url: ref.url }, null);
      const got = fetchedRef(ref, result);
      if (got === null) {
        return reply(this.linkFailure(turn, ref, result));
      }
      fetched.push(got);
    }
    return opensArchive(turn, fetched)
      ? reply(fileTurnReply(routeText('archiveLink', turn.locale), turn.startedAt))
      : this.carryOut({ ...turn, sources: fetched });
  }

  private linkFailure(turn: FileTurn, ref: FileRef, result: DeliverFileResponse): LinkFileReply {
    const code =
      result.code === LinkFileResultCode.DELIVERED ||
      result.code === LinkFileResultCode.RENDER_NEEDED
        ? LinkFileResultCode.FAILED
        : result.code;
    const text = linkReplyText(code, turn.locale, {
      name: result.sourceName === '' ? ref.name : result.sourceName,
      source: result.sourceMimeType ?? ref.name,
      format: '',
      status: String(result.httpStatus ?? ''),
    });
    return fileTurnReply(text, turn.startedAt);
  }

  /** Routing read the operations, not whether the words change too: one short question settles it. */
  private async withWords(turn: FileTurn): Promise<FileTurn> {
    const [ref] = turn.sources;
    const target = ref === undefined || !mayAlsoReword(turn) ? null : targetOf(turn, ref);
    if (ref === undefined || target === null) {
      return turn;
    }
    const changes = await this.maker.changesWords(turn, ref, target);
    if (changes === null) {
      return namesAChange(turn) ? { ...turn, wordsUnread: true } : turn;
    }
    return changes ? { ...turn, intent: { ...turn.intent, changesWords: true } } : turn;
  }

  /** A locked file is opened with a password this chat already knows, before one is asked for. */
  private async carryOut(given: FileTurn): Promise<FileTurnOutcome> {
    const turn = await this.withWords(given);
    const first = await this.attempt(turn);
    if ('outcome' in first) {
      return first.outcome;
    }
    for (const next of withKnownPasswords(turn)) {
      const made = await this.attempt(next);
      if ('outcome' in made) {
        return this.sayLostLock(turn, next, made.outcome);
      }
    }
    const isWrong = first.locked === FileErrorCode.WRONG_PASSWORD;
    return this.askPassword(turn, isWrong ? 'wrongPassword' : 'askPassword');
  }

  private sayLostLock(turn: FileTurn, opened: FileTurn, made: FileTurnOutcome): FileTurnOutcome {
    const isFile =
      made.kind === FileTurnOutcomeKind.REPLY &&
      Object.hasOwn(made.reply.metadata, DELIVERED_FILE_IDS_METADATA_KEY);
    return isFile && lostItsLock(turn, opened)
      ? reply(withNotes(made.reply, [fileTurnText('lostLock', turn.locale)]))
      : made;
  }

  private async attempt(turn: FileTurn): Promise<MadeAnswer> {
    const answer = makeFilePlan(turn);
    if (answer.kind !== 'PLAN') {
      return answer.kind === 'ASK_PASSWORD' && answer.key === 'askPassword'
        ? { locked: FileErrorCode.PASSWORD_REQUIRED }
        : { outcome: this.unplanned(turn, answer) };
    }
    const { plan } = answer;
    const { locale } = turn;
    const engines = await this.engines();
    const { action } = turn.intent;
    const asked = plan.formats.map((format) => ({
      format,
      answer: routesFor({ ...plan, action, format }, engines),
    }));
    const routes = asked.flatMap(({ answer: { routes: ways } }) => ways);
    if (routes.length === 0) {
      const refused = asked.map(({ answer: route }) => route);
      return { outcome: this.refuse(turn, plan, refused, engines) };
    }
    const kept = plan.rewords === true ? routes.filter((route) => !rewords(route)) : [];
    const notes = [
      ...changesNote(plan.ops, action, locale),
      ...(kept.length === 0 && turn.wordsUnread !== true ? [] : [routeText('wordsKept', locale)]),
      ...plan.notes,
      ...asked.flatMap(({ format: type, answer: { routes: ways, left } }) => {
        const format = formatName(type);
        if (ways.length === 0) {
          return [fileTurnText('notMade', locale, { format })];
        }
        return left.length === 0
          ? []
          : [routeText('leftOut', locale, { name: refNames(left), format })];
      }),
    ];
    return this.maker.make(turn, routes, notes);
  }

  private unplanned(
    turn: FileTurn,
    answer: Exclude<FilePlanAnswer, { kind: 'PLAN' }>,
  ): FileTurnOutcome {
    if (answer.kind === 'UNSUPPORTED') {
      return this.unsupported(turn, turn.sources[0], answer.format);
    }
    if (answer.kind === 'ASK_PASSWORD') {
      return this.askPassword(turn, answer.key);
    }
    // Asked once already: asking the same again would go in circles.
    return answer.key === 'askValue' && askedForAValue(turn)
      ? reply(fileTurnReply(fileTurnText('badEdit', turn.locale), turn.startedAt))
      : this.ask(turn, answer.key, answer.missing);
  }

  // The engines a switch turned off are not offered. Unknown (file-service busy) means all: it
  // answers for itself when the work reaches it.
  private async engines(): Promise<Engines> {
    const known = await this.transforms.capabilities();
    return known === null
      ? undefined
      : new Set([
          ...known.engines,
          FileEngineId.CREATE,
          FileEngineId.NICHE,
          FileEngineId.VISUALS,
          FileEngineId.PROJECT,
          FileEngineId.TRANSLATE,
          FileEngineId.LINK,
        ]);
  }

  /** Nothing can be made as asked: what is not possible, and in which types it all is. */
  private refuse(
    turn: FileTurn,
    plan: FilePlan,
    answers: readonly RouteAnswer[],
    engines: Engines,
  ): FileTurnOutcome {
    const [format] = plan.formats;
    const blocked = answers.flatMap((answer) => answer.blocked);
    if (format === undefined || blocked.length === 0) {
      return this.unsupported(turn, plan.sources[0], format ?? '');
    }
    const { locale, startedAt } = turn;
    const formats = plan.formats.map(formatName).join(', ');
    const name = plan.sources.length === 0 ? formats : refNames(plan.sources);
    const what = opNames(blocked, locale);
    const said = routeText('cannotDo', locale, { name, format: formats, what });
    const choices = FALLBACK_OFFERS.filter(
      (other) =>
        !plan.formats.includes(other) &&
        worksWhole(routesFor({ ...plan, action: turn.intent.action, format: other }, engines)),
    ).map(formatName);
    this.logger.log(`refuse: thread=${turn.threadId} ops=${[...new Set(blocked)].join(',')}`);
    if (choices.length === 0) {
      return reply(fileTurnReply(said, startedAt));
    }
    // "zip" alone goes on from here; a password is asked for again, it was never stored.
    const text = [said, fileTurnText('canMake', locale, { choices: choices.join(', ') })].join(' ');
    const ambiguity = { missing: FileMissing.FORMAT, choices };
    const intent = { ...turn.intent, ambiguity };
    return this.ask({ ...turn, intent }, 'askFormat', FileMissing.FORMAT, text);
  }

  /** `own` is a model's question; without one the platform asks in its own words. */
  ask(turn: FileTurn, key: FileTurnReplyKey, missing: FileMissing, own = ''): FileTurnOutcome {
    const choices = turn.intent.ambiguity?.choices ?? [];
    const question = [
      own === '' ? fileTurnText(key, turn.locale) : own,
      ...(choices.length === 0 || own !== ''
        ? []
        : [fileTurnText('choices', turn.locale, { choices: choices.join(', ') })]),
    ].join(' ');
    // A source found from the chat is written down, or the answer would find none. Files the user
    // still has to choose from stay out: naming them would take them all.
    const choosing = missing === FileMissing.SOURCE && choices.length > 0;
    const { intent } = turn;
    const sources = choosing ? intent.sources : turn.sources.map((ref) => ref.handle);
    return reply(
      questionReply(
        {
          kind: FilePendingKind.QUESTION,
          question,
          request: turn.request,
          intent: {
            ...intent,
            sources,
            action: actionOf(turn, missing),
            ambiguity: { missing, choices },
          },
          refs: turn.sources.map(storable),
        },
        turn.startedAt,
      ),
    );
  }

  /** The answer to this one is a password: it is never shown to a model and never stored in clear. */
  askPassword(turn: FileTurn, key: FilePasswordKey): FileTurnOutcome {
    const adding = key === 'askNewPassword' || key === 'quotePassword';
    const mode = adding ? FilePasswordMode.ADD : FilePasswordMode.REMOVE;
    return reply(
      questionReply(
        {
          kind: FilePendingKind.PASSWORD,
          question: fileTurnText(key, turn.locale),
          request: turn.request,
          intent: { ...turn.intent, ops: opsAskingPassword(turn.intent.ops, mode) },
          refs: turn.sources.map(storable),
        },
        turn.startedAt,
      ),
    );
  }

  unsupported(turn: FileTurn, ref: FileRef | undefined, format: string): FileTurnOutcome {
    const { locale, startedAt } = turn;
    const asked = format.toUpperCase();
    const text =
      ref === undefined
        ? fileTurnText('unsupportedNew', locale, { format: asked })
        : fileTurnText('unsupported', locale, { format: asked, name: ref.name });
    const offered = offeredFormats(ref, resolveFileFormat(format), undefined)
      .slice(0, OFFERED_CHOICES)
      .map((name) => name.toUpperCase());
    const instead =
      offered.length === 0
        ? []
        : [fileTurnText('canMake', locale, { choices: offered.join(', ') })];
    this.logger.log(`unsupported: thread=${turn.threadId} format=${format.slice(0, 16)}`);
    return reply(
      fileTurnReply([text, ...instead].join(' '), startedAt, { [FILE_TURN_METADATA_KEY]: {} }),
    );
  }
}
