import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { DELIVERED_FILE_IDS_METADATA_KEY } from '../../chat-messages/constants/link-file.constants';
import { PAYG_WORKFLOW_PLATFORM_SUMMARY } from '../../chat-messages/constants/payg.constants';
import type { LinkFileReply } from '../../chat-messages/types/link-file-turn.types';
import { isPaygRefusal } from '../../chat-messages/utilities/payg-refusal.utility';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { PlatformMediaClient } from '../clients/platform-media.client';
import { FILE_TURN_METADATA_KEY } from '../constants/file-turn.constants';
import { FilePendingKind } from '../enums/file-pending-kind.enum';
import type { FileTurn } from '../types/file-turn.types';
import type {
  PlatformMediaAnswer,
  PlatformMediaFile,
  PlatformMediaJob,
  PlatformStep,
} from '../types/platform-media.types';
import { currentFileJob } from '../utilities/file-job.utility';
import { storable } from '../utilities/file-request.utility';
import {
  failureText,
  fileTurnReply,
  fileTurnText,
  questionReply,
} from '../utilities/file-turn-reply.utility';
import { confirmedRights } from '../utilities/file-turn-state.utility';
import {
  baseFormat,
  directFormats,
  fetchedMediaRef,
  jobName,
  madeText,
  platformLinks,
  rightsOf,
} from '../utilities/platform-media.utility';
import { buildSummaryPrompt, parseSummary } from '../utilities/platform-summary.utility';
import { FileHelperModelManager } from './file-helper-model.manager';

/**
 * The sound or picture of platform links, with a short summary. The user first says they may copy
 * them; live-service holds the admin switch, the limits and the download.
 */
@Injectable()
export class PlatformFileManager {
  private readonly logger = new Logger(PlatformFileManager.name);

  constructor(
    private readonly media: PlatformMediaClient,
    private readonly helper: FileHelperModelManager,
    @Optional() private readonly tunables?: CachedSettingsReader,
  ) {}

  async handle(turn: FileTurn): Promise<PlatformStep> {
    const confirmed = confirmedRights(turn.messages);
    const unasked = platformLinks(turn).filter(({ url = '' }) => !confirmed.has(url));
    if (turn.rightsConfirmed !== true && unasked.length > 0) {
      return { kind: 'REPLY', reply: this.askRights(turn) };
    }
    const direct = directFormats(turn);
    return direct === null
      ? this.fetchSources(turn)
      : { kind: 'REPLY', reply: await this.handBack(turn, direct) };
  }

  /** The reply of the work done on fetched files, with what was said about rights and the summary. */
  async finish(
    turn: FileTurn,
    files: readonly PlatformMediaFile[],
    reply: LinkFileReply,
  ): Promise<LinkFileReply> {
    const hasFile = Reflect.has(reply.metadata, DELIVERED_FILE_IDS_METADATA_KEY);
    const summary = hasFile ? await this.summaryOf(turn, files) : '';
    const state: unknown = Reflect.get(reply.metadata, FILE_TURN_METADATA_KEY);
    return {
      response: {
        ...reply.response,
        content: [reply.response.content, summary].filter((part) => part !== '').join(' '),
      },
      metadata: {
        ...reply.metadata,
        [FILE_TURN_METADATA_KEY]: { ...(state as object | undefined), ...rightsOf(turn) },
      },
    };
  }

  private askRights(turn: FileTurn): LinkFileReply {
    const { outputFormats } = turn.intent;
    const named = outputFormats.filter((name) => name !== 'same');
    const format = (named.length === 0 ? [baseFormat(turn)] : named)
      .map((name) => name.toUpperCase())
      .join(', ');
    return questionReply(
      {
        kind: FilePendingKind.RIGHTS,
        question: fileTurnText('rightsAsk', turn.locale, { format }),
        request: turn.request,
        intent: turn.intent,
        refs: turn.sources.map(storable),
      },
      turn.startedAt,
    );
  }

  /** Every link in every asked type, made by live-service itself. */
  private async handBack(
    turn: FileTurn,
    formats: readonly PlatformMediaJob['format'][],
  ): Promise<LinkFileReply> {
    const { locale, startedAt } = turn;
    const links = platformLinks(turn);
    const jobs = links.flatMap((link) => formats.map((format) => ({ link, format })));
    const limit = this.limit();
    const isOnlyLink = links.length === 1;
    const files: PlatformMediaFile[] = [];
    const made: string[] = [];
    const failed: string[] = [];
    for (const job of jobs.slice(0, limit)) {
      if (currentFileJob()?.stopped() === true) {
        break;
      }
      const answer = await this.fetch(turn, job);
      if (answer?.ok === true) {
        files.push(answer);
        made.push(jobName({ ...job, format: answer.format }, isOnlyLink));
        continue;
      }
      const why = answer?.message ?? failureText('ENGINE_UNAVAILABLE', locale);
      failed.push(jobs.length === 1 ? why : `${jobName(job, isOnlyLink)}: ${why}`);
    }
    const parts = [
      ...(made.length === 0 ? [] : [madeText(turn, made)]),
      ...failed,
      ...this.leftOut(
        turn,
        jobs.slice(limit).map((job) => jobName(job, isOnlyLink)),
      ),
    ];
    if (made.length > 0) {
      if (turn.intent.outputFormats.length === 0) {
        const format = formats.map((name) => name.toUpperCase()).join(', ');
        parts.push(fileTurnText('defaultFormat', locale, { format }));
      }
      parts.push(await this.summaryOf(turn, files));
    }
    return fileTurnReply(parts.join(' '), startedAt, {
      [FILE_TURN_METADATA_KEY]: rightsOf(turn),
      ...(files.length === 0
        ? {}
        : { [DELIVERED_FILE_IDS_METADATA_KEY]: files.map((file) => file.fileId) }),
    });
  }

  /**
   * One file per link for the converter to work on. A job on several links needs all of them, so one
   * that fails, or more links than one message may fetch, ends it: nothing is made from a part.
   */
  private async fetchSources(turn: FileTurn): Promise<PlatformStep> {
    const { locale, startedAt } = turn;
    const links = platformLinks(turn);
    const format = baseFormat(turn);
    const metadata = { [FILE_TURN_METADATA_KEY]: rightsOf(turn) };
    const over = links.slice(this.limit());
    if (over.length > 0) {
      const names = over.map((link) => link.url ?? link.name);
      const text = this.leftOut(turn, names).join(' ');
      return { kind: 'REPLY', reply: fileTurnReply(text, startedAt, metadata) };
    }
    const sources = [...turn.sources];
    const files: PlatformMediaFile[] = [];
    for (const link of links) {
      const answer = await this.fetch(turn, { link, format });
      if (answer?.ok !== true) {
        const why = answer?.message ?? failureText('ENGINE_UNAVAILABLE', locale);
        const text = links.length === 1 ? why : `${link.url ?? link.name}: ${why}`;
        return { kind: 'REPLY', reply: fileTurnReply(text, startedAt, metadata) };
      }
      files.push(answer);
      sources.splice(sources.indexOf(link), 1, fetchedMediaRef(link, answer));
    }
    return { kind: 'FETCHED', sources, files };
  }

  private async fetch(
    turn: FileTurn,
    { link, format }: PlatformMediaJob,
  ): Promise<PlatformMediaAnswer | null> {
    const { userId, locale: language } = turn;
    const answer = await this.media.deliver(
      { userId, url: link.url ?? '', format, rightsConfirmed: true, language },
      readChatSetting(this.tunables, chatSettingsRegistry.settings.platformMediaTimeoutMs),
    );
    this.logger.log(
      `fetch: thread=${turn.threadId} format=${format} ok=${String(answer?.ok ?? null)}`,
    );
    return answer;
  }

  private limit(): number {
    return readChatSetting(this.tunables, chatSettingsRegistry.settings.platformMediaMaxFiles);
  }

  private leftOut(turn: FileTurn, names: readonly string[]): string[] {
    const count = String(this.limit());
    return names.length === 0
      ? []
      : [fileTurnText('leftOut', turn.locale, { count, name: names.join(', ') })];
  }

  /** One summary per video, paid for in tokens like any answer. The files are kept when it fails. */
  private async summaryOf(turn: FileTurn, files: readonly PlatformMediaFile[]): Promise<string> {
    const { settings } = chatSettingsRegistry;
    const videos = new Map(
      files.flatMap(({ summarySource }) =>
        summarySource === null ? [] : [[summarySource.canonicalUrl, summarySource] as const],
      ),
    );
    const summaries: string[] = [];
    for (const [index, source] of [...videos.values()].entries()) {
      const summary = await this.helper
        .ask(turn, {
          prompt: buildSummaryPrompt(source, turn.locale),
          workflow: PAYG_WORKFLOW_PLATFORM_SUMMARY,
          part: String(index),
          maxOutputTokens: readChatSetting(this.tunables, settings.fileEditPlanMinOutputTokens),
          parse: parseSummary,
        })
        .catch((error: unknown) => {
          if (isPaygRefusal(error)) {
            return null;
          }
          throw error;
        });
      if (summary !== null) {
        const title = videos.size === 1 ? '' : ` ${source.title}:`;
        summaries.push(`\n\n${fileTurnText('summary', turn.locale)}${title} ${summary}`);
      }
    }
    return summaries.length === 0 ? fileTurnText('noSummary', turn.locale) : summaries.join('');
  }
}
