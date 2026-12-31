import { Injectable, Logger, Optional } from '@nestjs/common';
import { type BoughtCreditOptions } from '@claw/shared-entitlements';
import { CachedSettingsReader } from '@claw/shared-settings';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { DEEP_RESEARCH_WRITER_CANDIDATES_PATH } from '../constants/deep-research.constants';
import { ROUTING_TO_CHAT_PROVIDER } from '../constants/file-writer.constants';
import { AccessControlService } from '../services/access-control.service';
import type { FileWriterCandidate } from '../types/file-writer.types';
import { ModelExposureClient } from './model-exposure.client';

export type DeepResearchWriterModel = { provider: string; model: string };

/**
 * The model that writes a Deep research report when the user's pick failed, and when the chat is on Auto. The admin
 * orders them on the Smart Router "Assistant models" tab (role DEEP_RESEARCH_WRITER); routing-service has no per-turn
 * route for this, so the list is read the way the file writer's is, cached for a minute, and filtered here by what
 * is still offered and what this user's plan may use. Nothing usable means null: the caller says so, never guesses.
 */
@Injectable()
export class DeepResearchFallbackModelClient {
  private readonly logger = new Logger(DeepResearchFallbackModelClient.name);
  private readonly exposure = new ModelExposureClient();
  private cached: { candidates: readonly FileWriterCandidate[]; expiresAt: number } | null = null;

  constructor(
    private readonly access: AccessControlService,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  /** The first usable writer for this user, skipping the model that already failed. */
  async resolve(
    userId: string,
    failed: DeepResearchWriterModel | null,
  ): Promise<DeepResearchWriterModel | null> {
    for (const pick of await this.picks(failed)) {
      // The platform chooses here, so a model only bought credit opens is skipped (ADR-350).
      if (await this.isUsable(userId, pick, {})) {
        return pick;
      }
    }
    return null;
  }

  /** Every writer the admin listed that is still offered and that this user's plan may use, in the admin's order. */
  async usableWriters(
    userId: string,
    except: DeepResearchWriterModel | null,
  ): Promise<DeepResearchWriterModel[]> {
    const usable: DeepResearchWriterModel[] = [];
    for (const pick of await this.picks(except)) {
      if (await this.isUsable(userId, pick)) {
        usable.push(pick);
      }
    }
    return usable;
  }

  /** The admin's list as chat's own provider and model names, without the one to skip. */
  private async picks(except: DeepResearchWriterModel | null): Promise<DeepResearchWriterModel[]> {
    return (await this.candidates())
      .map((candidate) => ({
        provider: ROUTING_TO_CHAT_PROVIDER[candidate.provider] ?? candidate.provider,
        model: candidate.modelAlias,
      }))
      .filter(
        (pick) =>
          except === null || except.provider !== pick.provider || except.model !== pick.model,
      );
  }

  /** True when the model is still offered and the user's plan may use it. Never throws. */
  async isUsable(
    userId: string,
    pick: DeepResearchWriterModel,
    credit?: BoughtCreditOptions,
  ): Promise<boolean> {
    try {
      if (!(await this.exposure.isExposed(pick.provider, pick.model))) {
        return false;
      }
      await this.access.assertRoutedAgentModel(userId, pick.provider, pick.model, credit);
      return true;
    } catch {
      // The plan refuses this model for this user: the next candidate is tried.
      return false;
    }
  }

  private async candidates(): Promise<readonly FileWriterCandidate[]> {
    if (this.cached !== null && this.cached.expiresAt > Date.now()) {
      return this.cached.candidates;
    }
    try {
      const response = await httpRequest<readonly FileWriterCandidate[]>({
        url: `${AppConfig.get().ROUTING_SERVICE_URL}${DEEP_RESEARCH_WRITER_CANDIDATES_PATH}`,
        method: 'GET',
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: readChatSetting(
          this.settings,
          chatSettingsRegistry.settings.deepResearchStartTimeoutMs,
        ),
      });
      if (!response.ok || !Array.isArray(response.data)) {
        this.logger.warn(`candidates: routing-service answered ${String(response.status)}`);
        return this.cached?.candidates ?? [];
      }
      this.cached = {
        candidates: response.data,
        expiresAt:
          Date.now() +
          readChatSetting(
            this.settings,
            chatSettingsRegistry.settings.deepResearchWriterListCacheMs,
          ),
      };
      return response.data;
    } catch (error: unknown) {
      this.logger.warn(`candidates: ${error instanceof Error ? error.message : 'error'}`);
      return this.cached?.candidates ?? [];
    }
  }
}
