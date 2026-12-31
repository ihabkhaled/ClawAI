import { Injectable, Logger } from '@nestjs/common';
import {
  DEEP_RESEARCH_REPORT_CHARS_CEILING,
  type DeepResearchEvidence,
  DeepResearchJobSize,
  DeepResearchOwnershipLabel,
  DeepResearchReadRoute,
  DeepResearchSourceType,
  HttpMethod,
} from '@claw/shared-types';
import { httpRequest } from '@claw/shared-utilities';
import { z } from 'zod';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader } from '../../../common/utilities';
import {
  DEEP_RESEARCH_CONSENT_REQUIRED_CODE,
  DEEP_RESEARCH_IDEMPOTENCY_PREFIX,
  DEEP_RESEARCH_JOBS_PATH,
  DEEP_RESEARCH_MAX_EVIDENCE_SOURCES,
  DEEP_RESEARCH_MAX_EXCERPT_CHARS,
  DEEP_RESEARCH_MAX_NOTE_CHARS,
  DEEP_RESEARCH_MAX_SUBQUESTIONS,
  DEEP_RESEARCH_MAX_TOPIC_CHARS,
} from '../constants/deep-research.constants';
import { DeepResearchStartKind } from '../enums/deep-research-start-kind.enum';
import type {
  DeepResearchStartBody,
  DeepResearchStartResult,
  DeepResearchWriteResult,
} from '../types/deep-research.types';

const text = (max: number): z.ZodType<string> =>
  z.string().transform((value) => value.slice(0, max));

const sourceSchema = z.object({
  index: z.number().int().min(1).max(100_000),
  url: text(2_048),
  host: text(255),
  title: text(300).nullable().default(null),
  note: text(DEEP_RESEARCH_MAX_NOTE_CHARS).nullable().default(null),
  excerpt: text(DEEP_RESEARCH_MAX_EXCERPT_CHARS).nullable().default(null),
  sourceType: z.nativeEnum(DeepResearchSourceType).catch(DeepResearchSourceType.OTHER),
  language: text(35).nullable().default(null),
  country: text(8).nullable().default(null),
  readRoute: z.nativeEnum(DeepResearchReadRoute).catch(DeepResearchReadRoute.SNIPPET),
  ownershipLabel: z
    .nativeEnum(DeepResearchOwnershipLabel)
    .catch(DeepResearchOwnershipLabel.UNKNOWN),
  publishedAt: text(40).nullable().default(null),
  sameOriginAs: z.number().int().min(1).max(100_000).optional().catch(undefined),
  primary: z.boolean().optional().catch(undefined),
  corroboratedBy: z.array(z.number().int().min(1).max(100_000)).max(20).optional().catch(undefined),
  differsFrom: z.array(z.number().int().min(1).max(100_000)).max(20).optional().catch(undefined),
});

const evidenceSchema = z.object({
  jobId: z.string().min(1).max(128),
  topic: text(DEEP_RESEARCH_MAX_TOPIC_CHARS),
  focus: text(1_000).nullable().default(null),
  language: text(35).default('en'),
  // Absent from an older research-service; an unknown value reads as absent, and the writer then uses the Standard length.
  size: z.nativeEnum(DeepResearchJobSize).optional().catch(undefined),
  subQuestions: z
    .array(text(500))
    .default([])
    .transform((items) => items.slice(0, DEEP_RESEARCH_MAX_SUBQUESTIONS)),
  sources: z
    .array(sourceSchema)
    .transform((items) => items.slice(0, DEEP_RESEARCH_MAX_EVIDENCE_SOURCES)),
  coverage: z.object({
    searches: z.number().int().nonnegative().default(0),
    linksSeen: z.number().int().nonnegative().default(0),
    pagesRead: z.number().int().nonnegative().default(0),
    pagesNotOpened: z.number().int().nonnegative().default(0),
    // A job may search every supported language (54 and any an option adds); a bad list never costs the report.
    languages: z.array(text(35)).max(200).default([]).catch([]),
    // Absent from an older research-service; an unreadable list reads as absent and the report still goes out.
    languageOutcomes: z
      .array(
        z.object({
          language: text(35),
          outcome: z.enum(['USEFUL', 'NOTHING_FOUND', 'SEARCH_FAILED', 'NOT_SEARCHED']),
        }),
      )
      .max(200)
      .optional()
      .catch(undefined),
  }),
  model: z
    .object({ provider: text(64), model: text(255) })
    .nullable()
    .default(null),
  threadId: z.string().max(255).nullable().default(null),
  assistantMessageId: z.string().max(255).nullable().default(null),
  // The longest report research-service can be set to keep, so a stored report always arrives whole.
  reportMarkdown: text(DEEP_RESEARCH_REPORT_CHARS_CEILING).optional(),
  // Not caught: an unreadable price rule fails the read, so it can never pass as the old rule.
  pricePolicyVersion: z.number().int().min(1).optional(),
});

const startedSchema = z
  .object({
    id: z.string().min(1).max(128).optional(),
    jobId: z.string().min(1).max(128).optional(),
  })
  .passthrough();

/**
 * The range of a bought budget as research-service passes it on (ADR-311). Only these three reach the browser:
 * anything else, such as the margin an older release still sends, is removed.
 */
const budgetTermsSchema = z.object({
  minMicroUsd: z.number().int().min(0),
  maxMicroUsd: z.number().int().min(0),
  defaultMicroUsd: z.number().int().min(0),
});

const errorSchema = z
  .object({
    code: z.string().max(80).optional(),
    priceMicroUsd: z.number().optional(),
    details: z
      .object({
        priceMicroUsd: z.number().optional(),
        budget: budgetTermsSchema.optional().catch(undefined),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

/**
 * chat-service to research-service for Deep research (CONTRACTS.md section 4). A reply is parsed against a schema with
 * size caps: the evidence carries text from the open web and is never trusted whole.
 */
@Injectable()
export class DeepResearchClient {
  private readonly logger = new Logger(DeepResearchClient.name);

  /**
   * Asks research-service to admit and start a job. Idempotent on `chat:<userMessageId>`: a retry never makes a
   * second job or a second charge. Throws only when research-service did not answer; a refusal is a result.
   */
  async startJob(body: DeepResearchStartBody, timeoutMs: number): Promise<DeepResearchStartResult> {
    const response = await httpRequest<unknown>({
      url: `${AppConfig.get().RESEARCH_SERVICE_URL}${DEEP_RESEARCH_JOBS_PATH}`,
      method: HttpMethod.POST,
      headers: {
        Authorization: buildInterServiceAuthHeader(),
        'Idempotency-Key': `${DEEP_RESEARCH_IDEMPOTENCY_PREFIX}${body.userMessageId}`,
      },
      // Exactly the contract's fields: research-service refuses an unknown one. The key is chat:<userMessageId>.
      body,
      timeoutMs,
    });
    if (response.ok) {
      const parsed = startedSchema.safeParse(response.data);
      const jobId = parsed.success ? (parsed.data.id ?? parsed.data.jobId) : undefined;
      if (jobId === undefined) {
        throw new Error('research-service started a job without an id');
      }
      return { kind: DeepResearchStartKind.STARTED, jobId };
    }
    const error = errorSchema.safeParse(response.data);
    const code = error.success ? (error.data.code ?? '') : '';
    if (response.status === 409 && code === DEEP_RESEARCH_CONSENT_REQUIRED_CODE) {
      const price = error.success
        ? (error.data.priceMicroUsd ?? error.data.details?.priceMicroUsd)
        : undefined;
      const budget = error.success ? error.data.details?.budget : undefined;
      return {
        kind: DeepResearchStartKind.CONSENT,
        priceMicroUsd: price ?? null,
        ...(budget === undefined ? {} : { budget }),
      };
    }
    if (response.status >= 400 && response.status < 500) {
      return {
        kind: DeepResearchStartKind.REFUSED,
        code: code.length > 0 ? code : 'DEEP_RESEARCH_REFUSED',
        status: response.status,
      };
    }
    throw new Error(`research-service answered ${String(response.status)}`);
  }

  /** Ends a job that was started but whose messages could not be stored. Never throws: the caller is already failing. */
  async cancelJob(jobId: string, userId: string, timeoutMs: number): Promise<boolean> {
    try {
      const response = await httpRequest<unknown>({
        url: `${AppConfig.get().RESEARCH_SERVICE_URL}${DEEP_RESEARCH_JOBS_PATH}/${encodeURIComponent(jobId)}/cancel`,
        method: HttpMethod.POST,
        headers: { Authorization: buildInterServiceAuthHeader() },
        body: { userId },
        timeoutMs,
      });
      return response.ok;
    } catch (error: unknown) {
      this.logger.warn(
        `cancelJob: job ${jobId} was not cancelled - ${error instanceof Error ? error.message : 'error'}`,
      );
      return false;
    }
  }

  /** The evidence of one job, or null when the job is gone, not the user's, or not ready. */
  async readEvidence(
    jobId: string,
    userId: string,
    timeoutMs: number,
  ): Promise<DeepResearchEvidence | null> {
    const response = await httpRequest<unknown>({
      url: `${AppConfig.get().RESEARCH_SERVICE_URL}${DEEP_RESEARCH_JOBS_PATH}/${encodeURIComponent(jobId)}/evidence?userId=${encodeURIComponent(userId)}`,
      method: HttpMethod.GET,
      headers: { Authorization: buildInterServiceAuthHeader() },
      timeoutMs,
    });
    if (!response.ok) {
      if (response.status >= 500) {
        throw new Error(`research-service answered ${String(response.status)}`);
      }
      return null;
    }
    const parsed = evidenceSchema.safeParse(response.data);
    if (!parsed.success) {
      this.logger.warn(`readEvidence: job ${jobId} evidence failed its schema check`);
      return null;
    }
    return parsed.data;
  }

  /** Tells research-service a report is still being written. A missing route or a refusal is not an error. */
  async reportProgress(jobId: string, userId: string, timeoutMs: number): Promise<void> {
    await httpRequest<unknown>({
      url: `${AppConfig.get().RESEARCH_SERVICE_URL}${DEEP_RESEARCH_JOBS_PATH}/${encodeURIComponent(jobId)}/writing`,
      method: HttpMethod.POST,
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: { userId },
      timeoutMs,
    });
  }

  /** The finished report (or the failure) of one job. Returns false when research-service did not take it. */
  async writeBack(
    jobId: string,
    userId: string,
    result: DeepResearchWriteResult,
    timeoutMs: number,
  ): Promise<boolean> {
    const response = await httpRequest<unknown>({
      url: `${AppConfig.get().RESEARCH_SERVICE_URL}${DEEP_RESEARCH_JOBS_PATH}/${encodeURIComponent(jobId)}/report`,
      method: HttpMethod.POST,
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: { userId, ...result },
      timeoutMs,
    });
    if (response.ok) {
      return true;
    }
    if (response.status >= 500) {
      throw new Error(`research-service answered ${String(response.status)}`);
    }
    this.logger.warn(
      `writeBack: job ${jobId} refused the report (status ${String(response.status)})`,
    );
    return false;
  }
}
