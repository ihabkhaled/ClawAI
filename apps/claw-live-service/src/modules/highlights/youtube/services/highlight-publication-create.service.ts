import { Injectable } from '@nestjs/common';
import { HighlightErrorCode, type HighlightPublicationListResponse } from '@claw/shared-types';

import { HIGHLIGHT_DEFAULT_OPEN_PUBLICATIONS_PER_USER } from '../../contracts/constants/highlight-policy.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPublicationRow } from '../../shared/types/highlight-publication-row.types';
import { toHighlightPublicationView } from '../../shared/utilities/highlight-publication-view.utility';
import { HIGHLIGHT_PUBLISH_KEY_PATTERN } from '../constants/highlight-youtube-upload.constants';
import { HighlightPublicationRepository } from '../repositories/highlight-publication.repository';
import { HighlightPublishSourceRepository } from '../repositories/highlight-publish-source.repository';
import type {
  HighlightClipPublishCommand,
  HighlightJobPublishCommand,
  HighlightNewPublication,
  HighlightPublicationBody,
  HighlightPublicationChoice,
  HighlightPublishClipRow,
  HighlightPublishTarget,
} from '../types/highlight-publication.types';
import {
  highlightActiveKey,
  highlightDeclarations,
  highlightPublishableRendition,
  isHighlightSameRequest,
  toHighlightNewPublication,
} from '../utilities/highlight-publication-build.utility';
import { isHighlightYoutubeText } from '../utilities/highlight-youtube-content.utility';
import { HighlightPublicationAdmissionService } from './highlight-publication-admission.service';
import { HighlightPublicationEventService } from './highlight-publication-event.service';
import { HighlightPublicationScheduleService } from './highlight-publication-schedule.service';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import { HighlightYoutubeGateService } from './highlight-youtube-gate.service';

/**
 * "Upload to my YouTube", for one clip or a job's clips. A repeated Idempotency-Key returns the
 * first uploads before anything else is checked; another request under it is a conflict. The clip
 * text is frozen into the upload exactly as it stands, and so are its publish time and the
 * fingerprint of the requested schedule (ADR-313).
 */
@Injectable()
export class HighlightPublicationCreateService {
  constructor(
    private readonly gate: HighlightYoutubeGateService,
    private readonly admission: HighlightPublicationAdmissionService,
    private readonly sources: HighlightPublishSourceRepository,
    private readonly publications: HighlightPublicationRepository,
    private readonly events: HighlightPublicationEventService,
    private readonly access: HighlightAccessService,
    private readonly schedule: HighlightPublicationScheduleService,
  ) {}

  async forClip(command: HighlightClipPublishCommand): Promise<HighlightPublicationListResponse> {
    const key = this.key(command.idempotencyKey);
    const first = await this.publications.findByKey(command.userId, key);
    if (first.length > 0) {
      return this.replay(first, command.body, (row) => row.clipId === command.clipId);
    }
    const choice = await this.choice(command.userId, command.body, key);
    const clip = await this.sources.findOwnedClip(command.userId, command.clipId);
    if (clip === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    await this.admission.requireSource(command.userId, clip.jobId, clip.job, choice.accountId);
    const target = this.targetOf(clip, choice);
    return this.insert(choice, await this.rows(choice, [target]));
  }

  async forJob(command: HighlightJobPublishCommand): Promise<HighlightPublicationListResponse> {
    const key = this.key(command.idempotencyKey);
    const first = await this.publications.findByKey(command.userId, key);
    const wanted = command.body.clipIds === undefined ? null : new Set(command.body.clipIds);
    if (first.length > 0) {
      return this.replay(
        first,
        command.body,
        (row) => row.jobId === command.jobId && (wanted === null || wanted.has(row.clipId)),
      );
    }
    const choice = await this.choice(command.userId, command.body, key);
    const clips = await this.jobClips(command.userId, command.jobId, wanted);
    const [sample] = clips;
    if (sample === undefined) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CLIP_NOT_READY);
    }
    await this.admission.requireSource(command.userId, command.jobId, sample.job, choice.accountId);
    const targets = await this.jobTargets(clips, choice, wanted !== null);
    return this.insert(choice, await this.rows(choice, targets));
  }

  private async choice(
    userId: string,
    body: HighlightPublicationBody,
    idempotencyKey: string,
  ): Promise<HighlightPublicationChoice> {
    await this.access.requireNewWork(userId);
    await this.gate.requirePublishing();
    const declarations = highlightDeclarations(body);
    if (declarations === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_DECLARATIONS_REQUIRED);
    }
    const account = await this.admission.requireAccount(userId, body.accountId);
    return {
      ...declarations,
      userId,
      accountId: account.id,
      aspect: body.aspect,
      visibility: body.visibility,
      notifySubscribers: body.notifySubscribers ?? false,
      idempotencyKey,
      ...(body.schedule === undefined ? {} : { schedule: body.schedule }),
    };
  }

  private async jobClips(
    userId: string,
    jobId: string,
    wanted: ReadonlySet<string> | null,
  ): Promise<HighlightPublishClipRow[]> {
    if (!(await this.sources.ownsJob(userId, jobId))) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    }
    const clips = await this.sources.listJobClips(userId, jobId);
    if (wanted === null) return clips;
    const named = clips.filter((clip) => wanted.has(clip.id));
    if (named.length !== wanted.size) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    }
    return named;
  }

  /**
   * Named clips must all be publishable. "Every clip" takes those with a finished file of the
   * shape that are not already uploading to this channel.
   */
  private async jobTargets(
    clips: readonly HighlightPublishClipRow[],
    choice: HighlightPublicationChoice,
    named: boolean,
  ): Promise<HighlightPublishTarget[]> {
    if (named) return clips.map((clip) => this.targetOf(clip, choice));
    const ready = clips.flatMap((clip) => {
      const rendition = highlightPublishableRendition(clip, choice.aspect);
      return rendition === null ? [] : [{ clip, rendition }];
    });
    const taken = await this.publications.takenKeys(
      ready.map((target) => highlightActiveKey(target.rendition.id, choice.accountId)),
    );
    const open = ready.filter(
      (target) => !taken.has(highlightActiveKey(target.rendition.id, choice.accountId)),
    );
    if (open.length > 0) return open;
    throw new HighlightError(
      ready.length > 0
        ? HighlightErrorCode.HIGHLIGHT_YOUTUBE_DUPLICATE_PUBLICATION
        : HighlightErrorCode.HIGHLIGHT_CLIP_NOT_READY,
    );
  }

  private targetOf(
    clip: HighlightPublishClipRow,
    choice: HighlightPublicationChoice,
  ): HighlightPublishTarget {
    const rendition = highlightPublishableRendition(clip, choice.aspect);
    if (rendition === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CLIP_NOT_READY);
    }
    return { clip, rendition };
  }

  /** The uploads to write, targets in job clip order. A refused schedule queues none of them. */
  private async rows(
    choice: HighlightPublicationChoice,
    targets: readonly HighlightPublishTarget[],
  ): Promise<HighlightNewPublication[]> {
    const slots = await this.schedule.columns(
      choice,
      targets.map((target) => target.clip.id),
    );
    const rows: HighlightNewPublication[] = [];
    for (const [index, target] of targets.entries()) {
      rows.push({ ...(await this.checked(choice, target)), ...slots.at(index) });
    }
    return rows;
  }

  private async checked(
    choice: HighlightPublicationChoice,
    target: HighlightPublishTarget,
  ): Promise<HighlightNewPublication> {
    await this.admission.requireVideoFile(target.clip.jobId, target.rendition.videoAssetId);
    if (!isHighlightYoutubeText(target.clip)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CLIP_TEXT_INVALID);
    }
    return toHighlightNewPublication(choice, target.clip, target.rendition.id, new Date());
  }

  private async insert(
    choice: HighlightPublicationChoice,
    rows: readonly HighlightNewPublication[],
  ): Promise<HighlightPublicationListResponse> {
    const { policy } = await this.gate.requirePublishing();
    const limit =
      policy.youtubeOpenPublicationsPerUser ?? HIGHLIGHT_DEFAULT_OPEN_PUBLICATIONS_PER_USER;
    const open = await this.publications.countOpen(choice.userId);
    if (open + rows.length > limit) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_DAILY_LIMIT);
    }
    const created = await this.schedule.create(choice, rows);
    const stored = await this.publications.findByKey(choice.userId, choice.idempotencyKey);
    if (!created) return this.lostRace(choice, rows, stored);
    for (const row of stored) await this.events.announce(row.id);
    return { items: stored.map(toHighlightPublicationView) };
  }

  /**
   * A unique key refused the write: either this same request won a race and its uploads answer
   * this one too, or the key now holds another request, or the clip is already queued.
   */
  private lostRace(
    choice: HighlightPublicationChoice,
    rows: readonly HighlightNewPublication[],
    stored: readonly HighlightPublicationRow[],
  ): HighlightPublicationListResponse {
    if (stored.length === 0) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_DUPLICATE_PUBLICATION);
    }
    const queued = new Set(stored.map((row) => row.renditionId));
    return this.replay(stored, choice, () => rows.every((row) => queued.has(row.renditionId)));
  }

  private replay(
    rows: readonly HighlightPublicationRow[],
    body: HighlightPublicationBody,
    inScope: (row: HighlightPublicationRow) => boolean,
  ): HighlightPublicationListResponse {
    if (!rows.every((row) => inScope(row) && isHighlightSameRequest(row, body))) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_IDEMPOTENCY_CONFLICT);
    }
    return { items: rows.map(toHighlightPublicationView) };
  }

  private key(header: string | undefined): string {
    if (header === undefined || !HIGHLIGHT_PUBLISH_KEY_PATTERN.test(header)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_IDEMPOTENCY_KEY_REQUIRED);
    }
    return header;
  }
}
