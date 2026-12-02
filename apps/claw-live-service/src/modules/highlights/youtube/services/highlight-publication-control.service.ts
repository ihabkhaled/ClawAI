import { Injectable } from '@nestjs/common';
import {
  HighlightErrorCode,
  type HighlightPublicationView,
  type HighlightRetryPublicationRequest,
  type HighlightVisibility,
} from '@claw/shared-types';

import { HighlightPublicationStatus } from '../../../../generated/prisma';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPublicationRow } from '../../shared/types/highlight-publication-row.types';
import { toHighlightPublicationView } from '../../shared/utilities/highlight-publication-view.utility';
import { isHighlightAutomaticUpload } from '../../shared/utilities/highlight-automatic-upload.utility';
import {
  HIGHLIGHT_PENDING_PUBLICATION_STATUSES,
  HIGHLIGHT_RETRYABLE_STATUSES,
  HIGHLIGHT_WAITING_PUBLICATION_STATUSES,
} from '../constants/highlight-youtube-upload.constants';
import { HighlightPublicationRepository } from '../repositories/highlight-publication.repository';
import { HighlightPublishSourceRepository } from '../repositories/highlight-publish-source.repository';
import type {
  HighlightPublicationPatch,
  HighlightYoutubeText,
} from '../types/highlight-publication.types';
import { highlightActiveKey } from '../utilities/highlight-publication-build.utility';
import {
  highlightEndedPatch,
  isHighlightFinalDispatched,
  wasHighlightVideoReceived,
} from '../utilities/highlight-publication-state.utility';
import { highlightRetryPatch } from '../utilities/highlight-publication-retry.utility';
import { isHighlightYoutubeText } from '../utilities/highlight-youtube-content.utility';
import { HighlightPublicationAdmissionService } from './highlight-publication-admission.service';
import { HighlightPublicationEventService } from './highlight-publication-event.service';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import { HighlightYoutubeGateService } from './highlight-youtube-gate.service';

/** Cancel (always allowed), retry and the visibility of an upload that has not started. */
@Injectable()
export class HighlightPublicationControlService {
  constructor(
    private readonly gate: HighlightYoutubeGateService,
    private readonly admission: HighlightPublicationAdmissionService,
    private readonly sources: HighlightPublishSourceRepository,
    private readonly publications: HighlightPublicationRepository,
    private readonly events: HighlightPublicationEventService,
    private readonly access: HighlightAccessService,
  ) {}

  /** Refused once the last chunk is on its way: YouTube may already have the video. */
  async cancel(userId: string, publicationId: string): Promise<HighlightPublicationView> {
    const row = await this.owned(userId, publicationId);
    if (row.status === HighlightPublicationStatus.CANCELLED) return toHighlightPublicationView(row);
    if (
      !HIGHLIGHT_PENDING_PUBLICATION_STATUSES.includes(row.status) ||
      isHighlightFinalDispatched(row)
    ) {
      throw this.invalidState();
    }
    return this.apply(userId, row, {
      ...highlightEndedPatch(HighlightPublicationStatus.CANCELLED, null, new Date()),
      generation: { increment: 1 },
    });
  }

  /**
   * A new upload of a failed or unknown one. A video YouTube already has an id for is never sent
   * again, and an unknown outcome needs the user to accept a possible duplicate.
   */
  async retry(
    userId: string,
    publicationId: string,
    request: HighlightRetryPublicationRequest,
  ): Promise<HighlightPublicationView> {
    const row = await this.owned(userId, publicationId);
    if (!HIGHLIGHT_RETRYABLE_STATUSES.includes(row.status) || wasHighlightVideoReceived(row)) {
      throw this.invalidState();
    }
    if (
      row.status === HighlightPublicationStatus.OUTCOME_UNKNOWN &&
      request.acceptDuplicateRisk !== true
    ) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_OUTCOME_UNKNOWN);
    }
    await this.access.requireNewWork(userId);
    await this.gate.requirePublishing();
    const account = await this.admission.requireAccount(userId, row.accountId);
    const text = await this.retryText(userId, row);
    const patch = highlightRetryPatch(text, highlightActiveKey(row.renditionId, account.id));
    return this.apply(
      userId,
      row,
      patch,
      HighlightErrorCode.HIGHLIGHT_YOUTUBE_DUPLICATE_PUBLICATION,
    );
  }

  /**
   * Only before the upload starts (our scopes cannot change a video afterwards), and never for an
   * automatic upload, which stays private.
   */
  async changeVisibility(
    userId: string,
    publicationId: string,
    visibility: HighlightVisibility,
  ): Promise<HighlightPublicationView> {
    const row = await this.owned(userId, publicationId);
    await this.access.requireNewWork(userId);
    await this.gate.requirePublishing();
    if (
      isHighlightAutomaticUpload(row) ||
      !HIGHLIGHT_WAITING_PUBLICATION_STATUSES.includes(row.status) ||
      row.uploadSessionCipher !== null ||
      row.videoId !== null
    ) {
      throw this.invalidState();
    }
    return this.apply(userId, row, { visibility });
  }

  /**
   * The clip, its file, the source and the rights are checked again. The approved text stays
   * frozen; only after YouTube's limits refused it is the clip's edited text taken.
   */
  private async retryText(
    userId: string,
    row: HighlightPublicationRow,
  ): Promise<HighlightYoutubeText> {
    const clip = await this.sources.findOwnedClip(userId, row.clipId);
    if (clip === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CLIP_NOT_READY);
    // Asked first: an expired job has no ready file left, and the reason is what the user needs.
    await this.admission.requireSource(userId, clip.jobId, clip.job, row.accountId);
    const rendition = clip.renditions.find((item) => item.id === row.renditionId);
    if (rendition === undefined) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CLIP_NOT_READY);
    }
    await this.admission.requireVideoFile(clip.jobId, rendition.videoAssetId);
    const refreshed = row.errorCode === HighlightErrorCode.HIGHLIGHT_CLIP_TEXT_INVALID;
    const { title, description, tags } = refreshed ? clip : row;
    if (!isHighlightYoutubeText({ title, description, tags })) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CLIP_TEXT_INVALID);
    }
    return { title, description, tags };
  }

  private async apply(
    userId: string,
    row: HighlightPublicationRow,
    patch: HighlightPublicationPatch,
    refusal: HighlightErrorCode = HighlightErrorCode.HIGHLIGHT_INVALID_STATE,
  ): Promise<HighlightPublicationView> {
    if (!(await this.publications.patchUnchanged(row, patch))) throw new HighlightError(refusal);
    await this.events.announce(row.id);
    return toHighlightPublicationView(await this.owned(userId, row.id));
  }

  /** Another user's id and a missing id look the same. */
  private async owned(userId: string, publicationId: string): Promise<HighlightPublicationRow> {
    const row = await this.publications.findOwned(userId, publicationId);
    if (row === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    return row;
  }

  private invalidState(): HighlightError {
    return new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
  }
}
