import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { BusinessException } from '../../../common/errors';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { ModelExposureClient } from '../clients/model-exposure.client';
import { ModelContextWindowClient } from '../clients/model-context-window.client';
import { ModelOutputLimitClient } from '../clients/model-output-limit.client';
import {
  DEEP_RESEARCH_ALLOWANCE_TOO_SMALL_CODE,
  DEEP_RESEARCH_MESSAGE_KEYS,
  DEEP_RESEARCH_MODEL_NOT_ALLOWED_CODE,
} from '../constants/deep-research.constants';
import { AccessControlService } from '../services/access-control.service';
import type { DeepResearchPreflight, PreflightNumbers } from '../types/deep-research.types';
import { estimateReportTokens, modelWarnings } from '../utilities/deep-research-preflight.utility';

/**
 * The check before a Deep research job starts: can the chosen model do it, and can the user pay for the report in
 * tokens. The report is written by the user's own model through the token chokepoint, so it counts against their
 * daily and monthly limits. Nothing is spent here; a refusal comes before research-service is asked.
 */
@Injectable()
export class DeepResearchPreflightManager {
  private readonly logger = new Logger(DeepResearchPreflightManager.name);
  private readonly exposure = new ModelExposureClient();

  constructor(
    private readonly contextWindow: ModelContextWindowClient,
    private readonly outputLimit: ModelOutputLimitClient,
    private readonly accessControl: AccessControlService,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  async check(userId: string, provider: string, model: string): Promise<DeepResearchPreflight> {
    const [contextWindowTokens, maxOutput, remainingTokens] = await Promise.all([
      this.contextWindow.findContextWindowTokens(provider, model),
      this.outputLimit.find(provider, model),
      this.accessControl.remainingTokensFor(userId),
    ]);
    const facts = {
      contextWindowTokens,
      maxOutputTokens: maxOutput ?? null,
      remainingTokens,
    };
    const numbers = this.numbers();
    const estimatedTokens = estimateReportTokens(facts, numbers);
    return {
      provider,
      model,
      contextWindowTokens,
      maxOutputTokens: facts.maxOutputTokens,
      warnings: modelWarnings(facts, numbers),
      estimatedTokens,
      remainingTokens,
      fits: remainingTokens === null || remainingTokens >= estimatedTokens,
    };
  }

  /** The same check, refusing with a clear code before anything is spent when the allowance cannot cover a report. */
  async assertCanWrite(
    userId: string,
    provider: string,
    model: string,
  ): Promise<DeepResearchPreflight> {
    await this.assertModelUsable(userId, provider, model);
    const preflight = await this.check(userId, provider, model);
    if (!preflight.fits) {
      this.logger.warn(
        `assertCanWrite: user=${userId} needs about ${String(preflight.estimatedTokens)} tokens, has ${String(preflight.remainingTokens)}`,
      );
      throw new BusinessException(
        'Your remaining AI allowance cannot cover a Deep research report with this model. Pick a model that uses fewer tokens or wait for your limit to reset.',
        DEEP_RESEARCH_ALLOWANCE_TOO_SMALL_CODE,
        HttpStatus.TOO_MANY_REQUESTS,
        DEEP_RESEARCH_MESSAGE_KEYS.allowanceTooSmall,
        {
          estimatedTokens: preflight.estimatedTokens,
          remainingTokens: preflight.remainingTokens,
          warnings: preflight.warnings,
        },
      );
    }
    return preflight;
  }

  /** The chosen model must still be offered and be on the user's plan; research-service does not check it. */
  private async assertModelUsable(userId: string, provider: string, model: string): Promise<void> {
    const exposed = await this.exposure.isExposed(provider, model);
    if (!exposed) {
      throw this.modelRefusal();
    }
    // Throws the plan's own refusal (plan, cost class) when the user may not use it.
    await this.accessControl.assertRoutedAgentModel(userId, provider, model);
  }

  private modelRefusal(): BusinessException {
    return new BusinessException(
      'This model is not available for Deep research. Pick another model from the model list.',
      DEEP_RESEARCH_MODEL_NOT_ALLOWED_CODE,
      HttpStatus.FORBIDDEN,
      DEEP_RESEARCH_MESSAGE_KEYS.modelNotAllowed,
    );
  }

  private numbers(): PreflightNumbers {
    const s = chatSettingsRegistry.settings;
    return {
      reportWords: readChatSetting(this.settings, s.deepResearchReportWords),
      sectionOutputTokens: readChatSetting(this.settings, s.deepResearchSectionOutputTokens),
      windowPercent: readChatSetting(this.settings, s.deepResearchEvidenceWindowPercent),
      sections: readChatSetting(this.settings, s.deepResearchEstimatedSections),
      evidenceTokensPerSection: readChatSetting(
        this.settings,
        s.deepResearchEstimatedEvidenceTokens,
      ),
      warnSmallContextTokens: readChatSetting(this.settings, s.deepResearchWarnSmallContextTokens),
      warnSmallOutputTokens: readChatSetting(this.settings, s.deepResearchWarnSmallOutputTokens),
    };
  }
}
