import { HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { ThreadGenerationErrorCode } from '../../../common/enums/thread-generation-error-code.enum';
import { codedErrorBody } from '../../../common/utilities/coded-error-body.utility';
import { ACTIVE_GENERATION_SCAN_LIMIT } from '../constants/generation-concurrency.constants';
import { ACTIVE_GENERATION_JOB_STATUSES } from '../constants/publication-generation-owner.constants';
import { threadsSettingsRegistry } from '../../tunable-settings/settings/threads.settings';
import { PublicationsRepository } from '../repositories/publications.repository';
import { ThreadsGenerationClient } from './threads-generation.client';

/**
 * Refuses a new generation when the owner already has the maximum queued or running (ADR-176). The maximum is the
 * `threads.maxActiveGenerationsPerOwner` setting (rule 76), read on every start; it must stay at or above the
 * per-owner running cap of thread-generation-service.
 */
@Injectable()
export class GenerationActiveCapService {
  constructor(
    private readonly publications: PublicationsRepository,
    private readonly generation: ThreadsGenerationClient,
    private readonly settings: CachedSettingsReader,
  ) {}

  async assertBelowCap(ownerId: string): Promise<void> {
    const cap = this.settings.get(threadsSettingsRegistry.settings.maxActiveGenerationsPerOwner);
    const drafts = await this.publications.findDraftJobs(ownerId, ACTIVE_GENERATION_SCAN_LIMIT);
    // Only a draft can be running, so fewer drafts than the cap can never reach it.
    if (drafts.length < cap) return;
    const states = await Promise.all(drafts.map(({ jobId }) => this.statusOf(jobId, ownerId)));
    const active = states.filter(
      (status) => status !== null && ACTIVE_GENERATION_JOB_STATUSES.includes(status),
    ).length;
    if (active < cap) return;
    throw new HttpException(
      codedErrorBody(
        `You already have ${String(active)} Thread generations running. Wait for one to finish, or cancel one, then start again.`,
        ThreadGenerationErrorCode.TOO_MANY_ACTIVE,
        HttpStatus.TOO_MANY_REQUESTS,
        { limit: cap, active },
      ),
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  /** A job the generation service no longer has is not running. Any other failure is not guessed at. */
  private async statusOf(jobId: string, ownerId: string): Promise<string | null> {
    try {
      return (await this.generation.getPrivateState(jobId, ownerId)).status;
    } catch (error: unknown) {
      if (error instanceof NotFoundException) return null;
      throw error;
    }
  }
}
