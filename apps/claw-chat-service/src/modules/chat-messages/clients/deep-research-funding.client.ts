import { Injectable, Logger } from '@nestjs/common';
import {
  type DeepResearchReportCallAnswer,
  DeepResearchReportCallRefusal,
  type DeepResearchReportCallRequest,
  type DeepResearchReportCallResult,
  type DeepResearchReportFundingAnswer,
  type DeepResearchReportFundingRequest,
  HttpMethod,
} from '@claw/shared-types';
import { z } from 'zod';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import {
  DEEP_RESEARCH_FINAL_REFUSALS,
  DEEP_RESEARCH_JOBS_PATH,
} from '../constants/deep-research.constants';

const amount = z.number().int().min(0);

const fundingSchema = z.object({
  waiting: z.boolean(),
  reserveMicroUsd: amount.nullable(),
  models: z.array(
    z.object({
      provider: z.string(),
      model: z.string(),
      inputPerMillionMicroUsd: amount,
      outputPerMillionMicroUsd: amount,
    }),
  ),
});

const answerSchema = z.discriminatedUnion('granted', [
  z.object({
    granted: z.literal(true),
    grant: z.object({
      grantId: z.string().min(1).max(64),
      jobId: z.string(),
      operationId: z.string(),
      provider: z.string(),
      model: z.string(),
      maxOutputTokens: z.number().int().min(1),
      expiresAt: z.string(),
    }),
  }),
  z.object({ granted: z.literal(false), refusal: z.nativeEnum(DeepResearchReportCallRefusal) }),
]);

/**
 * Asks a Deep research job to pay for its report's model calls, and tells it how each one ended. Between services
 * only. Every unexpected answer throws: without a clear yes no call is made.
 */
@Injectable()
export class DeepResearchFundingClient {
  private readonly logger = new Logger(DeepResearchFundingClient.name);

  /** What is left for the report and each model's prices; null when the job is gone or not this person's. */
  async terms(
    jobId: string,
    body: DeepResearchReportFundingRequest,
    timeoutMs: number,
  ): Promise<DeepResearchReportFundingAnswer | null> {
    const { status, data } = await this.post(jobId, 'report-funding', body, timeoutMs);
    return status === 404 ? null : fundingSchema.parse(data);
  }

  async open(
    jobId: string,
    body: DeepResearchReportCallRequest,
    timeoutMs: number,
  ): Promise<DeepResearchReportCallAnswer> {
    const { status, data } = await this.post(jobId, 'report-calls', body, timeoutMs);
    return status === 404
      ? { granted: false, refusal: DeepResearchReportCallRefusal.NOT_WAITING }
      : answerSchema.parse(data);
  }

  /** False when research-service will never take it. Throws when it may take it later. */
  async close(
    jobId: string,
    body: DeepResearchReportCallResult,
    timeoutMs: number,
  ): Promise<boolean> {
    const { status } = await this.post(jobId, 'report-calls/result', body, timeoutMs, true);
    if (status >= 400) {
      this.logger.error(
        `close: job ${jobId} refused grant ${body.grantId ?? body.operationId} (${String(status)})`,
      );
    }
    return status < 400;
  }

  private async post(
    jobId: string,
    path: string,
    body: object,
    timeoutMs: number,
    refusalIsAnAnswer = false,
  ): Promise<{ status: number; data: unknown }> {
    const response = await httpRequest<unknown>({
      url: `${AppConfig.get().RESEARCH_SERVICE_URL}${DEEP_RESEARCH_JOBS_PATH}/${encodeURIComponent(jobId)}/${path}`,
      method: HttpMethod.POST,
      headers: { Authorization: buildInterServiceAuthHeader() },
      body,
      timeoutMs,
    });
    const refused = refusalIsAnAnswer && DEEP_RESEARCH_FINAL_REFUSALS.has(response.status);
    if (response.ok || response.status === 404 || refused) {
      return { status: response.status, data: response.data };
    }
    throw new Error(`research-service answered ${String(response.status)}`);
  }
}
