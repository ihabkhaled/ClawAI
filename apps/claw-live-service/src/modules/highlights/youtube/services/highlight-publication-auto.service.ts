import { Inject, Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode, HighlightVisibility } from '@claw/shared-types';

import { HighlightJobStatus, HighlightYoutubeAccountStatus } from '../../../../generated/prisma';
import { HIGHLIGHT_RIGHTS_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import { isHighlightResultsExpired } from '../../contracts/utilities/highlight-result-retention.utility';
import type { RightsPort } from '../../contracts/ports/highlight-rights.port';
import { HIGHLIGHT_AUTO_KEY_PREFIX } from '../../shared/constants/highlight-publication.constants';
import { HIGHLIGHT_AUTO_UPLOAD_MAX_PER_JOB } from '../constants/highlight-youtube-upload.constants';
import { HighlightPublicationRepository } from '../repositories/highlight-publication.repository';
import { HighlightPublishSourceRepository } from '../repositories/highlight-publish-source.repository';
import { HighlightYoutubeAccountRepository } from '../repositories/highlight-youtube-account.repository';
import type {
  HighlightAutoAdmission,
  HighlightAutoClipRow,
  HighlightAutoJobRow,
  HighlightPublicationChoice,
} from '../types/highlight-publication.types';
import type { HighlightStoredAccount } from '../types/highlight-youtube-account.types';
import {
  highlightAutoPlan,
  highlightPublishableRendition,
  toHighlightNewPublication,
} from '../utilities/highlight-publication-build.utility';
import { isHighlightAutoUploadable } from '../utilities/highlight-auto-eligibility.utility';
import { isHighlightYoutubeSource } from '../utilities/highlight-youtube-content.utility';
import { HighlightSourceOwnershipService } from './highlight-source-ownership.service';
import { HighlightPublicationEventService } from './highlight-publication-event.service';
import { HighlightYoutubeGateService } from './highlight-youtube-gate.service';

/**
 * Queues the uploads a finished job's auto-upload asked for: only clips that passed every check
 * (isHighlightAutoUploadable), at most HIGHLIGHT_AUTO_UPLOAD_MAX_PER_JOB per job, with the
 * visibility the user chose for the job (private unless they chose otherwise, ADR-270). It may be
 * called again for the same job: a clip that ever had an upload to the channel (also a cancelled or failed
 * one) is skipped, and the database allows one automatic upload of a file. A closed gate queues
 * nothing; an unreadable policy throws, so the caller tries again.
 */
@Injectable()
export class HighlightPublicationAutoService {
  private readonly logger = new Logger(HighlightPublicationAutoService.name);

  constructor(
    private readonly gate: HighlightYoutubeGateService,
    private readonly sources: HighlightPublishSourceRepository,
    private readonly accounts: HighlightYoutubeAccountRepository,
    private readonly publications: HighlightPublicationRepository,
    private readonly events: HighlightPublicationEventService,
    private readonly ownership: HighlightSourceOwnershipService,
    @Inject(HIGHLIGHT_RIGHTS_PORT) private readonly rights: RightsPort,
  ) {}

  /** How many uploads were queued. */
  async enqueue(jobId: string): Promise<number> {
    const job = await this.sources.findAutoJob(jobId);
    if (job === null || !this.wantsUpload(job) || !(await this.isOpen())) return 0;
    const admitted = await this.admit(job);
    if (admitted === null) return 0;
    const { account, choice } = admitted;
    let queued = 0;
    for (const clip of await this.waiting(job, choice, account.id)) {
      if (await this.queueOne(choice, clip, account)) queued += 1;
    }
    await this.announceAll(choice);
    this.logger.log(`job ${jobId}: ${String(queued)} automatic uploads queued`);
    return queued;
  }

  /**
   * The best-ranked clips that may upload by themselves and have no upload to this channel yet, no
   * more than the job's allowance has room for. The allowance counts every automatic upload the
   * job ever queued, so a deleted or cancelled clip never lets a lower-ranked one in.
   */
  private async waiting(
    job: HighlightAutoJobRow,
    choice: HighlightPublicationChoice,
    accountId: string,
  ): Promise<HighlightAutoClipRow[]> {
    const best = job.clips
      .filter((clip) => isHighlightAutoUploadable(clip.explanation))
      .slice(0, HIGHLIGHT_AUTO_UPLOAD_MAX_PER_JOB);
    const [done, automatic] = await Promise.all([
      this.publications.clipsWithPublication(
        best.map((clip) => clip.id),
        accountId,
      ),
      this.publications.findByKey(choice.userId, choice.idempotencyKey),
    ]);
    const used = new Set(automatic.map((row) => row.clipId)).size;
    return best
      .filter((clip) => !done.has(clip.id))
      .slice(0, Math.max(0, HIGHLIGHT_AUTO_UPLOAD_MAX_PER_JOB - used));
  }

  /** The job's own channel, the source's owner, its answers and the rights attestation; null when one is missing. */
  private async admit(job: HighlightAutoJobRow): Promise<HighlightAutoAdmission | null> {
    const account = await this.accounts.findOwned(job.userId, job.youtubeAccountId ?? '');
    if (account === null) return null;
    // A YouTube-link job uploads only to the channel that owns the video (ADR-258, chosen at creation
    // by ADR-260); a lookup that fails throws, so the delivery is tried again. A definite no uploads
    // nothing and leaves the reason on the job, for the job page to say it with an existing message.
    if (isHighlightYoutubeSource(job)) {
      const refusal = await this.ownership.refusal(job.id, job, account);
      if (refusal !== null) {
        await this.sources.recordAutoUploadNote(job.id, refusal);
        return null;
      }
    }
    const choice = this.choiceOf(job, account);
    const attested = choice !== null && (await this.rights.hasAttestation(job.userId, job.id));
    return attested ? { account, choice } : null;
  }

  private wantsUpload(job: HighlightAutoJobRow): boolean {
    const ended =
      job.status === HighlightJobStatus.COMPLETED ||
      job.status === HighlightJobStatus.COMPLETED_PARTIAL;
    return (
      ended &&
      job.autoUpload &&
      job.youtubeAccountId !== null &&
      !isHighlightResultsExpired(job, new Date())
    );
  }

  private async isOpen(): Promise<boolean> {
    try {
      await this.gate.requirePublishing();
      return true;
    } catch (error: unknown) {
      const closed =
        error instanceof HighlightError &&
        error.code !== HighlightErrorCode.HIGHLIGHT_POLICY_UNAVAILABLE &&
        error.code !== HighlightErrorCode.HIGHLIGHT_POLICY_INVALID;
      if (closed) return false;
      throw error;
    }
  }

  private choiceOf(
    job: HighlightAutoJobRow,
    account: HighlightStoredAccount,
  ): HighlightPublicationChoice | null {
    const plan = highlightAutoPlan(job.aspect, job.publishDefaults);
    if (plan === null) return null;
    return {
      ...plan,
      userId: job.userId,
      accountId: account.id,
      // The user's own choice (ADR-270); anything unreadable stays private.
      visibility: toEnumMember(HighlightVisibility, job.visibility) ?? HighlightVisibility.PRIVATE,
      idempotencyKey: `${HIGHLIGHT_AUTO_KEY_PREFIX}${job.id}`,
    };
  }

  private async queueOne(
    choice: HighlightPublicationChoice,
    clip: HighlightAutoClipRow,
    account: HighlightStoredAccount,
  ): Promise<boolean> {
    const rendition = highlightPublishableRendition(clip, choice.aspect);
    if (typeof rendition?.videoAssetId !== 'string') return false;
    const row = toHighlightNewPublication(choice, clip, rendition.id, new Date());
    // A channel that must be connected again holds the upload until the user does.
    const held =
      account.status === HighlightYoutubeAccountStatus.REAUTH_REQUIRED && row.errorCode === null
        ? { ...row, errorCode: HighlightErrorCode.HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED }
        : row;
    const created = await this.publications.createAll([held]);
    return created && row.activeKey !== null;
  }

  private async announceAll(choice: HighlightPublicationChoice): Promise<void> {
    for (const row of await this.publications.findByKey(choice.userId, choice.idempotencyKey)) {
      await this.events.announce(row.id);
    }
  }
}
