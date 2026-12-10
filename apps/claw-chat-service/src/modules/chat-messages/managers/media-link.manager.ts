import { setTimeout as delay } from 'node:timers/promises';

import { Injectable, Logger, Optional } from '@nestjs/common';
import { type MediaLinkDescribeItem, MediaLinkFailureCode } from '@claw/shared-types';

import { MediaLinkOrigin } from '../../../common/enums/media-link-origin.enum';
import { MediaWatchRefusal } from '../../../common/enums/media-watch-refusal.enum';
import { NarrationKind } from '../../../common/enums/narration-kind.enum';
import { RESEARCH_PLANNER_MIN_OUTPUT_TOKENS } from '../../../common/constants/research-gate.constants';
import { MediaLinkClient } from '../clients/media-link.client';
import { PlatformContentClient } from '../clients/platform-content.client';
import { PlatformContentProvenance } from '../../../common/enums/platform-content-provenance.enum';
import { PlatformContentStatus } from '../../../common/enums/platform-content-status.enum';
import {
  MEDIA_LINK_CLAIM_PENDING,
  MEDIA_LINK_CLAIM_POLL_MS,
} from '../constants/media-link-claim.constants';
import { MediaLinkClaimStore } from '../repositories/media-link-claim.store';
import {
  MEDIA_LINK_MAX_PASTED,
  MEDIA_LINK_MAX_PASTED_READ,
  MEDIA_LINK_MAX_SEARCH_WATCHED,
  MEDIA_LINK_TRANSCRIPT_POLL_MS,
  MEDIA_LINK_TURN_BUDGET_MS,
  MEDIA_LINK_WATCH_CAP_SECONDS,
  PLATFORM_CONTENT_RETRY_AFTER_LIVE,
} from '../constants/media-link.constants';
import { AccessControlService } from '../services/access-control.service';
import { NarrationService } from '../services/narration.service';
import { ResearchGateService } from '../services/research-gate.service';
import { StreamCancellationService } from '../services/stream-cancellation.service';
import type {
  MediaLinkTurn,
  MediaLinkTurnInput,
  MediaWatchCandidate,
  StoredMediaLink,
} from '../types/media-link-turn.types';
import type { ResearchStopClaim } from '../types/research-orchestration.types';
import { currentLocalOnlyTurn } from '../utilities/local-only-turn.utility';
import {
  captionsUnreadLinkFrom,
  isFollowUpCandidate,
  isUnwatchedLink,
  knownByAddress,
  mediaLinkAddress,
  mediaLinkSiteName,
  oneLinkPerVideo,
  pastedMediaCandidates,
  searchMediaCandidates,
  storedLinkFrom,
  withoutRefusal,
  withPaidFile,
} from '../utilities/media-link.utility';
import {
  blockedPlatformLinkFrom,
  isPlatformContentCandidate,
  platformContentLinkFrom,
} from '../utilities/platform-content-link.utility';
import {
  buildMediaWatchPrompt,
  parseMediaWatchDecision,
} from '../utilities/media-watch-decision.utility';

/**
 * Platform links of one turn (ADR-271): described by live-service (cheap, no download), then, only when a planner
 * model says the question needs it, downloaded as the user's own file so the uploaded-video pipeline transcribes and
 * looks at it, billed to the user like an attachment. Never throws and never runs past its time budget: the answer
 * is written with whatever was read. Both chat's send path and every other surface call this one place (rule 59).
 */
@Injectable()
export class MediaLinkManager {
  private readonly logger = new Logger(MediaLinkManager.name);

  constructor(
    private readonly client: MediaLinkClient,
    private readonly planner: ResearchGateService,
    private readonly accessControl: AccessControlService,
    private readonly narration: NarrationService,
    /** The thread's Stop button; optional so a hand-built manager (specs) runs without it. */
    @Optional() private readonly cancellation?: StreamCancellationService,
    /** One download per video across replicas; optional for the same reason. */
    @Optional() private readonly claims?: MediaLinkClaimStore,
    /** Social, blog, forum and developer pages as text (ADR-271 addendum); optional so older specs run without it. */
    @Optional() private readonly platformContent?: PlatformContentClient,
  ) {}

  async prepare(input: MediaLinkTurnInput): Promise<MediaLinkTurn> {
    const links: StoredMediaLink[] = [];
    const stop = this.claimStop(input.threadId);
    const deadline = AbortSignal.timeout(MEDIA_LINK_TURN_BUDGET_MS);
    const signal =
      stop.controller === undefined
        ? deadline
        : AbortSignal.any([stop.controller.signal, deadline]);
    try {
      const earlier = await this.read(input, links, signal);
      await this.watchWhatIsNeeded(input, links, earlier, signal);
    } catch (error: unknown) {
      this.logger.warn(`prepare: ${error instanceof Error ? error.message : 'unknown'}`);
    } finally {
      if (stop.owned) {
        this.cancellation?.release(input.threadId);
        if (
          stop.controller?.signal.aborted === true &&
          !StreamCancellationService.wasReplaced(stop.controller.signal)
        ) {
          this.cancellation?.carryStop(input.threadId);
        }
      }
    }
    return {
      links,
      fileIds: links.flatMap((link) => (link.fileId === undefined ? [] : [link.fileId])),
    };
  }

  /**
   * Describes the pasted links, then the first search results; a video already read is reused, under whatever
   * address it comes back. Returns the other links of the thread that were only read, which this message may need
   * to see.
   */
  private async read(
    input: MediaLinkTurnInput,
    links: StoredMediaLink[],
    signal: AbortSignal,
  ): Promise<StoredMediaLink[]> {
    const written = pastedMediaCandidates(input.text);
    const search = searchMediaCandidates(input.searchUrls ?? [], written);
    const pasted = input.searchOnly === true ? [] : written;
    const known = knownByAddress([...(input.reusable ?? []), ...(input.known ?? [])]);
    const named = [...pasted, ...search];
    links.push(
      ...named.flatMap((url) => {
        const link = known.get(url);
        return link === undefined ? [] : [withoutRefusal(link)];
      }),
    );
    await this.describeInto(
      input,
      links,
      pasted.filter((url) => !known.has(url)),
      MediaLinkOrigin.PASTED,
      signal,
    );
    await this.describeInto(
      input,
      links,
      search.filter((url) => !known.has(url)),
      MediaLinkOrigin.SEARCH,
      signal,
    );
    links.splice(
      0,
      links.length,
      ...oneLinkPerVideo(links.map((link) => withPaidFile(link, known))),
    );
    if (input.searchOnly === true) {
      return [];
    }
    const taken = new Set(links.map(mediaLinkAddress));
    return oneLinkPerVideo(input.known ?? [])
      .filter((link) => isFollowUpCandidate(link) && !taken.has(mediaLinkAddress(link)))
      .map(withoutRefusal);
  }

  private async describeInto(
    input: MediaLinkTurnInput,
    links: StoredMediaLink[],
    urls: readonly string[],
    origin: MediaLinkOrigin,
    signal: AbortSignal,
  ): Promise<void> {
    const items = await this.client.describe(input.userId, urls);
    const pages = await this.readPages(input, items, origin, signal);
    for (const item of items) {
      const page = pages.get(item.url);
      if (page !== undefined) {
        links.push(page);
        continue;
      }
      const link = await this.toLink(input.threadId, item, origin);
      if (link !== null) {
        links.push(link);
      }
    }
  }

  /**
   * A pasted link live-service did not read (a site it does not know, or a video platform whose live path refused) is a
   * social, blog, forum or developer page for research-service: its text, captions and comments, never a download. A
   * link live-service gave no answer for (switched off, unreachable) is left alone, so that switch covers these too.
   * The reads run together (at most the turn's pasted links), each within its own time and the turn's Stop and budget.
   * A link nothing answers for keeps the behaviour it had before.
   */
  private async readPages(
    input: MediaLinkTurnInput,
    items: readonly MediaLinkDescribeItem[],
    origin: MediaLinkOrigin,
    signal: AbortSignal,
  ): Promise<Map<string, StoredMediaLink>> {
    const pages = new Map<string, StoredMediaLink>();
    const client = this.platformContent;
    const asked = items.filter(
      (item) =>
        !item.ok &&
        item.description === undefined &&
        PLATFORM_CONTENT_RETRY_AFTER_LIVE.has(item.code) &&
        isPlatformContentCandidate(item.url),
    );
    if (client === undefined || origin !== MediaLinkOrigin.PASTED || asked.length === 0) {
      return pages;
    }
    const outcomes = await Promise.all(
      asked.slice(0, MEDIA_LINK_MAX_PASTED_READ).map(async (item) => ({
        url: item.url,
        outcome: signal.aborted ? null : await client.read(input.userId, item.url, signal),
      })),
    );
    for (const { url, outcome } of outcomes) {
      if (signal.aborted || outcome === null) {
        continue;
      }
      if (outcome.status === PlatformContentStatus.OK) {
        const link = platformContentLinkFrom(url, outcome.record);
        pages.set(url, link);
        await this.narration.append(input.threadId, {
          kind: NarrationKind.MEDIA_LINK_READ,
          params: {
            title: link.title,
            platform: mediaLinkSiteName(link.canonicalUrl),
            // A param, not a new kind: an older web client keeps showing its sentence.
            ...(outcome.record.provenance === PlatformContentProvenance.LIVE
              ? {}
              : { provenance: outcome.record.provenance }),
          },
        });
      } else if (outcome.status === PlatformContentStatus.BLOCKED) {
        const link = blockedPlatformLinkFrom(url, outcome.platform, outcome.reason);
        pages.set(url, link);
        await this.narration.append(input.threadId, {
          kind: NarrationKind.MEDIA_LINK_FAILED,
          params: {
            code: link.failureCode ?? MediaLinkFailureCode.UNAVAILABLE,
            host: mediaLinkSiteName(url) || mediaLinkSiteName(outcome.platform),
            blockedReason: outcome.reason,
          },
        });
      }
    }
    return pages;
  }

  /**
   * Not a platform link: nothing changes. A search result that cannot be read is silently left to its snippet. A video
   * whose captions alone could not be read keeps its title and description and is never downloaded.
   */
  private async toLink(
    threadId: string,
    item: MediaLinkDescribeItem,
    origin: MediaLinkOrigin,
  ): Promise<StoredMediaLink | null> {
    if (item.ok) {
      const link = storedLinkFrom(item.url, origin, item.description);
      await this.narration.append(threadId, {
        kind: NarrationKind.MEDIA_LINK_READ,
        params: { title: link.title, platform: mediaLinkSiteName(link.canonicalUrl) },
      });
      return link;
    }
    if (item.code === MediaLinkFailureCode.UNSUPPORTED_LINK) {
      return null;
    }
    const partial =
      item.description === undefined
        ? null
        : captionsUnreadLinkFrom(item.url, origin, item.description, item.code);
    if (origin === MediaLinkOrigin.SEARCH) {
      return partial;
    }
    await this.narrateFailure(threadId, item.url, item.code, partial !== null);
    return (
      partial ?? {
        url: item.url,
        origin,
        platform: '',
        canonicalUrl: item.url,
        title: '',
        description: '',
        uploader: null,
        durationSeconds: null,
        captionLanguage: null,
        captionSource: null,
        transcript: [],
        failureCode: item.code,
      }
    );
  }

  private async watchWhatIsNeeded(
    input: MediaLinkTurnInput,
    links: StoredMediaLink[],
    earlier: readonly StoredMediaLink[],
    signal: AbortSignal,
  ): Promise<void> {
    // A video, or a post's picture (no duration).
    const candidates = [...links.filter(isUnwatchedLink), ...earlier];
    if (candidates.length === 0) {
      return;
    }
    const searchRoom = MEDIA_LINK_MAX_SEARCH_WATCHED - (input.searchWatched ?? 0);
    for (const link of await this.chosenToWatch(input.text, candidates, earlier, searchRoom)) {
      if (signal.aborted) {
        return;
      }
      // An earlier link joins this turn only when it is watched (or refused) now.
      if (earlier.includes(link)) {
        links.push(link);
      }
      await this.watch(input, link, signal);
    }
  }

  /** A model decides (rule 67); no usable answer means text only. At most two pasted and one search video. */
  private async chosenToWatch(
    message: string,
    candidates: readonly StoredMediaLink[],
    earlier: readonly StoredMediaLink[],
    searchRoom: number,
  ): Promise<StoredMediaLink[]> {
    const facts: MediaWatchCandidate[] = candidates.map((link) => ({
      title: link.title,
      durationSeconds: link.durationSeconds,
      hasCaptions: link.transcript.length > 0,
      origin: link.origin,
      earlier: earlier.includes(link),
    }));
    const decision = await this.planner.askPlanner(
      buildMediaWatchPrompt(message, facts),
      RESEARCH_PLANNER_MIN_OUTPUT_TOKENS,
      (raw) => parseMediaWatchDecision(raw, facts.length),
    );
    this.logger.log(
      `chosenToWatch: candidates=${String(facts.length)} watch=${decision === null ? 'no answer' : String(decision.watch.length)}`,
    );
    const chosen = (decision?.watch ?? []).flatMap((number) => {
      const link = candidates.at(number - 1);
      return link === undefined ? [] : [link];
    });
    const of = (origin: MediaLinkOrigin, max: number): StoredMediaLink[] =>
      chosen.filter((link) => link.origin === origin).slice(0, max);
    return [
      ...of(MediaLinkOrigin.PASTED, MEDIA_LINK_MAX_PASTED),
      ...of(MediaLinkOrigin.SEARCH, Math.max(0, searchRoom)),
    ];
  }

  private async watch(
    input: MediaLinkTurnInput,
    link: StoredMediaLink,
    signal: AbortSignal,
  ): Promise<void> {
    const picture = link.durationSeconds === null;
    const allowed = await this.allowedSeconds(input.userId, link.durationSeconds);
    if (typeof allowed !== 'number') {
      link.refusal = allowed;
      await this.narration.append(input.threadId, {
        kind: NarrationKind.MEDIA_LINK_SKIPPED,
        params: { reason: allowed, title: link.title },
      });
      return;
    }
    const fileId = await this.downloadOnce(input, link, allowed, signal);
    if (fileId === null) {
      return;
    }
    link.fileId = fileId;
    if (!picture) {
      await this.narration.append(input.threadId, {
        kind: NarrationKind.MEDIA_LINK_TRANSCRIBING,
        params: { title: link.title },
      });
    }
    await this.waitForTranscript(fileId, input.userId, signal);
    if (!picture) {
      await this.noteCreditRefusal(input, link, fileId);
    }
  }

  /** The file of this video: another send's when it has one, else downloaded now. Null when there is none. */
  private async downloadOnce(
    input: MediaLinkTurnInput,
    link: StoredMediaLink,
    maxDurationSeconds: number,
    signal: AbortSignal,
  ): Promise<string | null> {
    const address = mediaLinkAddress(link);
    const held = await this.claimDownload(input.threadId, address, signal);
    if (held !== null) {
      return held ?? null;
    }
    await this.narration.append(input.threadId, {
      kind: NarrationKind.MEDIA_LINK_DOWNLOADING,
      params: { title: link.title, ...(link.durationSeconds === null ? { media: 'image' } : {}) },
    });
    const fetched = await this.client.fetch(
      { userId: input.userId, url: link.url, maxDurationSeconds },
      signal,
    );
    await this.settleClaim(input.threadId, address, fetched.ok ? fetched.fileId : null);
    if (!fetched.ok) {
      link.failureCode = fetched.code;
      await this.narrateFailure(input.threadId, link.url, fetched.code);
      return null;
    }
    return fetched.fileId;
  }

  /**
   * Null: this send downloads. A string: another send's file. Undefined: leave it, because it is still being
   * downloaded when the turn ran out, or nothing can say it is not (never start a second paid download).
   */
  private async claimDownload(
    threadId: string,
    address: string,
    signal: AbortSignal,
  ): Promise<string | null | undefined> {
    if (this.claims === undefined) {
      return null;
    }
    try {
      while (!signal.aborted) {
        const held = await this.claims.claim(threadId, address);
        if (held !== MEDIA_LINK_CLAIM_PENDING) {
          return held;
        }
        await delay(MEDIA_LINK_CLAIM_POLL_MS);
      }
    } catch (error: unknown) {
      this.logger.warn(`claimDownload: ${error instanceof Error ? error.message : 'unknown'}`);
    }
    return undefined;
  }

  private async settleClaim(
    threadId: string,
    address: string,
    fileId: string | null,
  ): Promise<void> {
    try {
      await (fileId === null
        ? this.claims?.release(threadId, address)
        : this.claims?.done(threadId, address, fileId));
    } catch (error: unknown) {
      this.logger.warn(`settleClaim: ${error instanceof Error ? error.message : 'unknown'}`);
    }
  }

  /** A transcription the user's credit refused is said plainly, in the work log and to the model. */
  private async noteCreditRefusal(
    input: MediaLinkTurnInput,
    link: StoredMediaLink,
    fileId: string,
  ): Promise<void> {
    const refusal = await this.client.transcriptRefusal(fileId, input.userId);
    if (refusal === null) {
      return;
    }
    link.transcriptRefusal = refusal;
    await this.narration.append(input.threadId, {
      kind: NarrationKind.MEDIA_LINK_NO_TRANSCRIPT,
      params: { reason: refusal, title: link.title },
    });
  }

  /**
   * The longest video to ask live-service for, or why nothing may be downloaded. Fails closed. A picture (null
   * duration) asks for 0 seconds, which live-service reads as "the picture only, never a video": it is billed and
   * gated as an attached image by the attachment pipeline.
   */
  private async allowedSeconds(
    userId: string,
    durationSeconds: number | null,
  ): Promise<number | MediaWatchRefusal> {
    if (currentLocalOnlyTurn() !== undefined) {
      return MediaWatchRefusal.LOCAL_ONLY;
    }
    if (durationSeconds === null) {
      return 0;
    }
    let limit: number | null | undefined;
    try {
      limit = await this.accessControl.maxVideoSecondsFor(userId);
    } catch (error: unknown) {
      this.logger.warn(`allowedSeconds: ${error instanceof Error ? error.message : 'unknown'}`);
      return MediaWatchRefusal.PLAN_UNKNOWN;
    }
    if (limit === undefined) {
      return MediaWatchRefusal.PLAN_UNKNOWN;
    }
    if (limit === 0) {
      return MediaWatchRefusal.PLAN_DISABLED;
    }
    const allowed = Math.min(limit ?? MEDIA_LINK_WATCH_CAP_SECONDS, MEDIA_LINK_WATCH_CAP_SECONDS);
    return durationSeconds > allowed ? MediaWatchRefusal.PLAN_TOO_LONG : allowed;
  }

  /** Bounded by the turn's budget and Stop. Context assembly says "still processing" if it is not done. */
  private async waitForTranscript(
    fileId: string,
    userId: string,
    signal: AbortSignal,
  ): Promise<void> {
    while (!signal.aborted) {
      const state = await this.client.ingestionState(fileId, userId);
      if (state !== 'PENDING' && state !== 'PROCESSING') {
        return;
      }
      await delay(MEDIA_LINK_TRANSCRIPT_POLL_MS);
    }
  }

  private async narrateFailure(
    threadId: string,
    url: string,
    code: MediaLinkFailureCode,
    captionsUnread = false,
  ): Promise<void> {
    await this.narration.append(threadId, {
      kind: NarrationKind.MEDIA_LINK_FAILED,
      params: {
        code,
        host: URL.canParse(url) ? new URL(url).hostname : url,
        // A param, not a new kind: an older web client keeps showing its failure sentence.
        ...(captionsUnread ? { captionsUnread: 1 } : {}),
      },
    });
  }

  private claimStop(threadId: string): ResearchStopClaim {
    if (this.cancellation === undefined) {
      return { owned: false };
    }
    const existing = this.cancellation.getController(threadId);
    return existing === undefined
      ? { controller: this.cancellation.register(threadId), owned: true }
      : { controller: existing, owned: false };
  }
}
