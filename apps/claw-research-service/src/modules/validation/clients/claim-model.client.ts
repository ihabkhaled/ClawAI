import { Injectable, Logger } from '@nestjs/common';
import { HighlightModelApiStyle, HttpMethod, platformModelApiStyleFor } from '@claw/shared-types';
import { declaredHost, httpRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import {
  CLAIM_MODEL_CANDIDATES_TTL_MS,
  CLAIM_MODEL_CONNECTOR_BY_PROVIDER,
  CLAIM_MODEL_CONNECTOR_CONFIG_PATH,
  CLAIM_MODEL_DEFAULT_BASE_URLS,
  CLAIM_MODEL_MAX_OUTPUT_TOKENS,
  CLAIM_MODEL_RATE_PATH,
  CLAIM_MODEL_ROLE,
  claimModelCandidatesPath,
} from '../constants/claim-model.constants';
import {
  claimModelCandidatesSchema,
  claimModelConnectionSchema,
  claimModelRateSchema,
} from '../schemas/claim-model.schema';
import {
  claimModelReplyOf,
  claimModelRequestOf,
  isRequestNeverSent,
} from '../utilities/claim-model-request.utility';
import type {
  ClaimModelCandidate,
  ClaimModelChoice,
  ClaimModelConnection,
  ClaimModelReply,
  ModelPrompt,
} from '../types/claim-model.types';

/**
 * The model calls of the claim comparison (ADR-252): which model an admin chose,
 * what it costs, the connector's own key (never a user's wallet) and one dial.
 * Never throws. Never logs a prompt, a reply or a key.
 */
@Injectable()
export class ClaimModelClient {
  private readonly logger = new Logger(ClaimModelClient.name);
  private readonly cached = new Map<
    string,
    { candidate: ClaimModelCandidate | null; until: number }
  >();

  /**
   * The first model of an assistant role this service can dial; null = the step of that role is off. The
   * claim comparison's role is the default; Deep research asks for its planner and notes roles the same way.
   */
  async candidate(
    timeoutMs: number,
    role: string = CLAIM_MODEL_ROLE,
  ): Promise<ClaimModelCandidate | null> {
    const kept = this.cached.get(role);
    if (kept !== undefined && kept.until > Date.now()) {
      return kept.candidate;
    }
    const listed = claimModelCandidatesSchema.safeParse(
      await this.internal(
        AppConfig.get().ROUTING_SERVICE_URL,
        claimModelCandidatesPath(role),
        timeoutMs,
      ),
    );
    if (!listed.success) {
      return null;
    }
    const candidate =
      listed.data.find((entry) => CLAIM_MODEL_CONNECTOR_BY_PROVIDER.has(entry.provider)) ?? null;
    this.cached.set(role, { candidate, until: Date.now() + CLAIM_MODEL_CANDIDATES_TTL_MS });
    return candidate;
  }

  /** The model with its OWN published rates; null when it has none (it is then not used). */
  async choice(
    candidate: ClaimModelCandidate,
    timeoutMs: number,
  ): Promise<ClaimModelChoice | null> {
    const connector = CLAIM_MODEL_CONNECTOR_BY_PROVIDER.get(candidate.provider);
    const style = platformModelApiStyleFor(connector ?? '');
    if (connector === undefined || style === null) {
      return null;
    }
    const path = `${CLAIM_MODEL_RATE_PATH}/${connector}/${encodeURIComponent(candidate.modelAlias)}`;
    const rate = claimModelRateSchema.safeParse(
      await this.internal(AppConfig.get().ROUTING_SERVICE_URL, path, timeoutMs),
    );
    if (!rate.success || !rate.data.isPriced || rate.data.isFallbackRate === true) {
      return null;
    }
    const { inputPerMillionMicroUsd, outputPerMillionMicroUsd } = rate.data;
    return inputPerMillionMicroUsd === null || outputPerMillionMicroUsd === null
      ? null
      : {
          connector,
          model: candidate.modelAlias,
          style,
          inputPerMillionMicroUsd,
          outputPerMillionMicroUsd,
        };
  }

  async connection(connector: string, timeoutMs: number): Promise<ClaimModelConnection | null> {
    const path = `${CLAIM_MODEL_CONNECTOR_CONFIG_PATH}?provider=${encodeURIComponent(connector)}`;
    const config = claimModelConnectionSchema.safeParse(
      await this.internal(AppConfig.get().CONNECTOR_SERVICE_URL, path, timeoutMs),
    );
    const baseUrl = config.success
      ? (config.data.baseUrl ?? CLAIM_MODEL_DEFAULT_BASE_URLS.get(connector))
      : undefined;
    return !config.success || baseUrl === undefined || baseUrl === ''
      ? null
      : { apiKey: config.data.apiKey, baseUrl };
  }

  async complete(
    choice: ClaimModelChoice,
    connection: ClaimModelConnection,
    prompt: ModelPrompt,
    timeoutMs: number,
    maxOutputTokens: number = CLAIM_MODEL_MAX_OUTPUT_TOKENS,
  ): Promise<ClaimModelReply> {
    const request = claimModelRequestOf(choice, connection, prompt, maxOutputTokens);
    const unanswered = { content: null, inputTokens: null, outputTokens: null };
    try {
      const response = await httpRequest<unknown>({
        url: request.url,
        method: HttpMethod.POST,
        headers: { Authorization: `Bearer ${connection.apiKey}` },
        body: request.body,
        timeoutMs,
        allowedHosts: declaredHost(request.base),
      });
      if (!response.ok) {
        // A refused request is not billed.
        this.logger.warn(`claim model ${choice.connector} status=${String(response.status)}`);
        return { ...unanswered, sent: false };
      }
      const ollama = choice.style === HighlightModelApiStyle.OLLAMA;
      return claimModelReplyOf(response.data, ollama);
    } catch (error: unknown) {
      this.logger.warn(`claim model ${choice.connector} got no readable answer`);
      return { ...unanswered, sent: !isRequestNeverSent(error) };
    }
  }

  /** A sibling's internal route with the service token; null on any failure. */
  private async internal(base: string, path: string, timeoutMs: number): Promise<unknown> {
    try {
      const response = await httpRequest<unknown>({
        url: `${base}${path}`,
        method: HttpMethod.GET,
        headers: { Authorization: `Service ${AppConfig.get().INTER_SERVICE_AUTH_TOKEN}` },
        timeoutMs,
        allowedHosts: declaredHost(base),
      });
      return response.ok ? response.data : null;
    } catch (error) {
      this.logger.warn(
        `claim model lookup failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return null;
    }
  }
}
