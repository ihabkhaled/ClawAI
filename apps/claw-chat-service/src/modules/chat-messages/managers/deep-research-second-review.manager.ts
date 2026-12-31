import { Injectable, Logger } from '@nestjs/common';
import {
  type DeepResearchEvidence,
  DeepResearchPriceLineKey,
  type DeepResearchReportModel,
} from '@claw/shared-types';

import { BusinessException } from '../../../common/errors';
import { DEEP_RESEARCH_JOB_MONEY_SPENT_CODE } from '../constants/deep-research.constants';
import { DEEP_REVIEW_EVIDENCE_SHARES } from '../constants/deep-research-review-text.constants';
import { reportSystemPrompt } from '../utilities/deep-research-prompt.utility';
import { citedEvidence, reviewPrompt } from '../utilities/deep-research-review.utility';
import { cleanCitations } from '../utilities/deep-research-citations.utility';
import type {
  DeepResearchReviewInput,
  DeepResearchSecondReview,
} from '../types/deep-research-review.types';
import { DeepResearchModelRunnerManager } from './deep-research-model-runner.manager';

/**
 * The second review a person added to a job: one call to a model other than the writer, which checks the finished
 * sections against the sources they cite. The call is granted on the option's own price line. It is made at most once;
 * without a usable answer the report goes out without it and the option's money returns.
 */
@Injectable()
export class DeepResearchSecondReviewManager {
  private readonly logger = new Logger(DeepResearchSecondReviewManager.name);

  constructor(private readonly runner: DeepResearchModelRunnerManager) {}

  async review(input: DeepResearchReviewInput): Promise<DeepResearchSecondReview | null> {
    const call = this.runner.forRun(input.job.userId, input.signal, {
      ...input.job,
      lineKey: DeepResearchPriceLineKey.SECOND_REVIEW,
    });
    for (const share of DEEP_REVIEW_EVIDENCE_SHARES) {
      const sources = citedEvidence(input.report, input.evidence, {
        excerptChars: Math.floor(input.excerptChars * share),
        tokens: Math.floor(input.evidenceTokens * share),
      });
      if (sources === '') {
        return null;
      }
      try {
        const reply = await call({
          provider: input.model.provider,
          model: input.model.model,
          system: reportSystemPrompt(input.evidence.language),
          prompt: reviewPrompt({ ...input.evidence, ...input, sources }),
          maxOutputTokens: input.outputTokens,
        });
        return this.reviewOf(reply.content, input.evidence, input.model);
      } catch (error: unknown) {
        const noRoom =
          error instanceof BusinessException && error.code === DEEP_RESEARCH_JOB_MONEY_SPENT_CODE;
        if (!noRoom) {
          this.logger.warn(
            `review: job ${input.job.jobId} - ${error instanceof Error ? error.message : 'error'}`,
          );
          return null;
        }
      }
    }
    return null;
  }

  private reviewOf(
    content: string,
    evidence: DeepResearchEvidence,
    model: DeepResearchReportModel,
  ): DeepResearchSecondReview | null {
    const known = new Set(evidence.sources.map((source) => source.index));
    const text = cleanCitations(content, known).text.trim();
    return text === '' ? null : { text, model: model.model };
  }
}
