import { Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { WebPictureClient } from '../clients/web-picture.client';
import { AnswerPicturesState } from '../enums/answer-pictures-state.enum';
import { AnswerPicturesRepository } from '../repositories/answer-pictures.repository';
import type {
  AnswerPicture,
  AnswerPicturesJob,
  FetchedPicture,
  PictureCandidate,
  PictureCopy,
  StoredAnswerPictures,
} from '../types/answer-pictures.types';
import type { VisionHelperCandidate } from '../types/vision-helper.types';
import { isStockPictureHost, withoutRepeats } from '../utilities/answer-pictures.utility';
import { PictureCheckManager } from './picture-check.manager';

/**
 * Makes the picture cards of one answer (ADR-359), after the answer is stored and only once: find what the
 * cited pages name, copy it (file-service fetches, scans and re-encodes), have a model look at every copy,
 * and keep only what it allows. Whatever goes wrong ends as "no pictures", never as an error in the chat.
 */
@Injectable()
export class AnswerPicturesManager {
  private readonly logger = new Logger(AnswerPicturesManager.name);

  constructor(
    private readonly pictures: WebPictureClient,
    private readonly check: PictureCheckManager,
    private readonly repository: AnswerPicturesRepository,
    private readonly settings: CachedSettingsReader,
  ) {}

  async build(job: AnswerPicturesJob, models: readonly VisionHelperCandidate[]): Promise<void> {
    const startedAt = Date.now();
    let items: AnswerPicture[] = [];
    try {
      items = await this.make(job, models);
    } catch (error: unknown) {
      this.logger.error(
        `build: message=${job.messageId} failed - ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
    const result: StoredAnswerPictures =
      items.length === 0
        ? { state: AnswerPicturesState.NONE }
        : { state: AnswerPicturesState.READY, items };
    try {
      const isStored = await this.repository.finish(job.messageId, job.token, result);
      this.logger.log(
        `build: message=${job.messageId} cards=${String(items.length)} stored=${String(isStored)} in ${String(Date.now() - startedAt)}ms`,
      );
    } catch (error: unknown) {
      // The claim goes stale on its own, and a later look takes it over.
      this.logger.error(
        `build: message=${job.messageId} not saved - ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  private async make(
    job: AnswerPicturesJob,
    models: readonly VisionHelperCandidate[],
  ): Promise<AnswerPicture[]> {
    const timeoutMs = readChatSetting(
      this.settings,
      chatSettingsRegistry.settings.answerPicturesCallTimeoutMs,
    );
    const named = await this.pictures.findOnPages(job.sources, timeoutMs);
    const candidates = this.worthFetching(named);
    if (candidates.length === 0) {
      return [];
    }
    const copies = await Promise.all(
      candidates.map(async (candidate): Promise<FetchedPicture | null> => {
        const copy = await this.pictures.read(candidate.pictureUrl, timeoutMs);
        const from = copy?.finalUrl ?? candidate.pictureUrl;
        // A redirect must not lead to a picture agency either.
        return copy === null || isStockPictureHost(from)
          ? null
          : {
              copy: {
                url: candidate.url,
                title: candidate.title,
                base64: copy.base64,
                width: copy.width,
                height: copy.height,
              },
              redirectedTo: from === candidate.pictureUrl ? null : from,
            };
      }),
    );
    const read = withoutRepeats(
      await this.fromAllowedSites(
        copies.filter((copy) => copy !== null),
        timeoutMs,
      ),
    );
    if (read.length === 0) {
      return [];
    }
    const allowed = await this.check.allowed(job, read, models);
    return this.keep(
      job.userId,
      allowed.slice(
        0,
        readChatSetting(this.settings, chatSettingsRegistry.settings.answerPicturesMaxCards),
      ),
      timeoutMs,
    );
  }

  /** The address a page names was checked before it was handed over; one a redirect led to is checked here. */
  private async fromAllowedSites(
    fetched: readonly FetchedPicture[],
    timeoutMs: number,
  ): Promise<PictureCopy[]> {
    const landings = fetched.flatMap(({ redirectedTo }) =>
      redirectedTo === null ? [] : [redirectedTo],
    );
    const allowed = await this.pictures.allowedAddresses([...new Set(landings)], timeoutMs);
    return fetched
      .filter(({ redirectedTo }) => redirectedTo === null || allowed.has(redirectedTo))
      .map(({ copy }) => copy);
  }

  /** Each address once, no picture agency, and no more than an admin allows. */
  private worthFetching(named: readonly PictureCandidate[]): PictureCandidate[] {
    const most = readChatSetting(
      this.settings,
      chatSettingsRegistry.settings.answerPicturesMaxChecked,
    );
    const byAddress = new Map<string, PictureCandidate>();
    for (const candidate of named) {
      if (
        !byAddress.has(candidate.pictureUrl) &&
        !isStockPictureHost(candidate.url) &&
        !isStockPictureHost(candidate.pictureUrl)
      ) {
        byAddress.set(candidate.pictureUrl, candidate);
      }
    }
    return [...byAddress.values()].slice(0, most);
  }

  private async keep(
    userId: string,
    allowed: readonly PictureCopy[],
    timeoutMs: number,
  ): Promise<AnswerPicture[]> {
    const kept = await Promise.all(
      allowed.map(async ({ base64, title, url, width, height }): Promise<AnswerPicture | null> => {
        const fileId = await this.pictures.store(userId, base64, timeoutMs);
        return fileId === null ? null : { fileId, title, url, width, height };
      }),
    );
    return kept.filter((item) => item !== null);
  }
}
