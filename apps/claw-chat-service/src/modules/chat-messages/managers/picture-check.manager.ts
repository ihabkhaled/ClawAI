import { Injectable, Logger } from '@nestjs/common';
import { PaygSurface } from '@claw/shared-types';

import { MediaCapabilityState } from '../../../common/enums/media-capability-state.enum';
import { ModelCapabilityClient } from '../clients/model-capability.client';
import { VisionHelperCandidatesClient } from '../clients/vision-helper-candidates.client';
import { PICTURE_CHECK_SYSTEM_PROMPT } from '../constants/answer-pictures.constants';
import { PAYG_WORKFLOW_PICTURE_CHECK } from '../constants/payg.constants';
import type { PictureCheckRun, PictureCopy } from '../types/answer-pictures.types';
import type { VisionHelperCandidate } from '../types/vision-helper.types';
import { pictureCheckPrompt, shownPictures } from '../utilities/answer-pictures.utility';
import { raceDeadline } from '../utilities/deadline.utility';
import { toVisionHelperCandidates } from '../utilities/vision-helper.utility';
import { ChatExecutionManager } from './chat-execution.manager';

/**
 * The model that looks at every picture before anyone sees it (ADR-359): watermarked, copyrighted, unsafe
 * and useless ones are dropped. One call for all pictures of an answer, on the admin's VISION_HELPER
 * models, billed like helper vision (held, then settled on measured usage). No verdict means no picture.
 */
@Injectable()
export class PictureCheckManager {
  private readonly logger = new Logger(PictureCheckManager.name);

  constructor(
    private readonly candidatesClient: VisionHelperCandidatesClient,
    private readonly capabilities: ModelCapabilityClient,
    private readonly execution: ChatExecutionManager,
  ) {}

  /** The admin's helper models the catalog says can see. Empty: no picture can be checked. */
  async models(): Promise<VisionHelperCandidate[]> {
    const candidates = toVisionHelperCandidates(await this.candidatesClient.resolve(), false);
    const checked = await Promise.all(
      candidates.map(async (candidate) => {
        const { vision } = await this.capabilities.resolve(candidate.provider, candidate.model);
        return vision === MediaCapabilityState.SUPPORTED ? [candidate] : [];
      }),
    );
    return checked.flat();
  }

  /** The pictures that may be shown. The next model is tried only when one failed without an answer. */
  async allowed(
    job: PictureCheckRun,
    pictures: readonly PictureCopy[],
    models: readonly VisionHelperCandidate[],
  ): Promise<PictureCopy[]> {
    for (const [attempt, model] of models.entries()) {
      const reply = await this.ask(job, pictures, model, attempt);
      if (reply !== null) {
        const shown = new Set(shownPictures(reply, pictures.length));
        this.logger.log(
          `allowed: ${String(shown.size)} of ${String(pictures.length)} by ${model.provider}/${model.model}`,
        );
        return pictures.filter((_, position) => shown.has(position));
      }
    }
    return [];
  }

  private async ask(
    job: PictureCheckRun,
    pictures: readonly PictureCopy[],
    model: VisionHelperCandidate,
    attempt: number,
  ): Promise<string | null> {
    try {
      const raced = await raceDeadline(
        this.execution.generateOnce({
          userId: job.userId,
          surface: PaygSurface.VISION_HELPER,
          workflow: PAYG_WORKFLOW_PICTURE_CHECK,
          requestId: `${job.token}:pictures:${String(attempt)}`,
          provider: model.provider,
          model: model.model,
          systemPrompt: PICTURE_CHECK_SYSTEM_PROMPT,
          userPrompt: pictureCheckPrompt(pictures),
          maxTokens: model.maxTokens,
          images: pictures.map(({ base64 }) => ({ base64 })),
        }),
        model.timeoutMs,
      );
      // A call that is only slow still settles on its own: asking another model would pay twice.
      return raced.timedOut ? '' : raced.value.content;
    } catch (error: unknown) {
      this.logger.warn(
        `ask: ${model.provider}/${model.model} gave no answer (${error instanceof Error ? error.name : 'unknown'})`,
      );
      return null;
    }
  }
}
