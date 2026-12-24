import { Logger } from '@nestjs/common';
import { declaredHost } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import {
  CONNECTOR_CONFIG_PATH,
  CONNECTOR_CONFIG_TIMEOUT_MS,
} from '../../../common/constants/research-gate.constants';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import {
  RESEARCH_GATE_GEMINI_COMPLETIONS_PATH,
  RESEARCH_GATE_GEMINI_CONNECTOR,
  RESEARCH_GATE_SPEND_CONTEXT,
  RESEARCH_GATE_SPEND_USER_ID,
} from '../constants/research-gate-gemini.constants';
import type { ConnectorConfigResponse } from '../types/execution.types';
import type { GeminiGateReply } from '../types/research-gate-gemini.types';
import type { ResearchGateCandidate } from '../types/research-gate.types';
import {
  buildGeminiGateRequestBody,
  geminiGateModel,
  readGeminiGateReply,
  resolveGeminiGateBaseUrl,
} from '../utilities/research-gate-gemini.utility';
import { UnbilledThinkingClient } from './unbilled-thinking.client';

/**
 * The research gate's LAST backup (2026-12-24): Gemini, with the key an admin saved on the Gemini connector.
 *
 * On 2026-12-23 every Ollama Cloud model answered 429 for about 50 minutes, the gate could dial nothing else, and
 * live web search and the thinking lines stopped for everyone. The gate walks the admin's ordered list and only
 * reaches an entry here when every earlier one failed, so Gemini costs nothing while Ollama answers.
 *
 * Who pays: the platform, never the user. The helper is not a charge to a person (it must work for a user with no
 * credit, and the gate takes no user), so no hold, no quota and no wallet is touched. The spend is RECORDED: one
 * record per call that reached the provider, in auth-service next to the hidden-thinking records (ADR-267), under a
 * fixed platform name, with the output tokens the provider billed and the published price of the prompt and the answer.
 *
 * Same contract as the other model calls of the gate: JSON only, null on any failure (the walk then ends as it
 * does today), no key in a URL or a log, and no provider text in a log (only the status).
 */
export class ResearchGateGeminiClient {
  private readonly logger = new Logger(ResearchGateGeminiClient.name);
  private readonly spend = new UnbilledThinkingClient();

  async generate(
    candidate: ResearchGateCandidate,
    prompt: string,
    minOutputTokens: number,
  ): Promise<string | null> {
    const credential = await this.fetchCredential();
    if (credential === null) {
      this.logger.warn('generate: no Gemini connector key; skipping this model');
      return null;
    }
    const baseUrl = resolveGeminiGateBaseUrl(credential.baseUrl);
    try {
      const response = await httpRequest<unknown>({
        url: `${baseUrl}${RESEARCH_GATE_GEMINI_COMPLETIONS_PATH}`,
        // Admin-configured connector base URL: on no static allowlist, so the caller declares it.
        allowedHosts: declaredHost(baseUrl),
        method: 'POST',
        // The key is a header, never a URL. A gateway's own headers go first so they cannot replace it.
        headers: { ...credential.gatewayHeaders, Authorization: `Bearer ${credential.apiKey}` },
        body: buildGeminiGateRequestBody(candidate, prompt, minOutputTokens),
        timeoutMs: candidate.timeoutMs,
      });
      if (!response.ok) {
        this.logger.warn(
          `generate: ${candidate.modelAlias} on Gemini returned ${String(response.status)}`,
        );
        return null;
      }
      const reply = readGeminiGateReply(response.data);
      this.recordSpend(candidate, reply);
      if (reply.text === null) {
        this.logger.warn(
          `generate: ${candidate.modelAlias} on Gemini gave no text (billed=${String(reply.billedOutputTokens)})`,
        );
      }
      return reply.text;
    } catch (error) {
      // The error name only: the provider's own text is never logged.
      this.logger.warn(
        `generate: ${candidate.modelAlias} on Gemini failed (${error instanceof Error ? error.name : 'unknown'})`,
      );
      return null;
    }
  }

  /** One record for a call the provider answered, whether or not its text was usable: the tokens were billed. */
  private recordSpend(candidate: ResearchGateCandidate, reply: GeminiGateReply): void {
    if (reply.billedOutputTokens < 1) {
      return;
    }
    void this.spend.record({
      userId: RESEARCH_GATE_SPEND_USER_ID,
      provider: RESEARCH_GATE_GEMINI_CONNECTOR,
      model: geminiGateModel(candidate.modelAlias),
      thinkingTokens: reply.billedOutputTokens,
      promptTokens: reply.promptTokens,
      promptPaidByPlatform: true,
      context: RESEARCH_GATE_SPEND_CONTEXT,
      answered: reply.text !== null,
    });
  }

  private async fetchCredential(): Promise<ConnectorConfigResponse | null> {
    try {
      const response = await httpRequest<ConnectorConfigResponse>({
        url: `${AppConfig.get().CONNECTOR_SERVICE_URL}${CONNECTOR_CONFIG_PATH}?provider=${encodeURIComponent(RESEARCH_GATE_GEMINI_CONNECTOR)}`,
        method: 'GET',
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: CONNECTOR_CONFIG_TIMEOUT_MS,
      });
      return response.ok && response.data.apiKey.length > 0 ? response.data : null;
    } catch {
      return null;
    }
  }
}
