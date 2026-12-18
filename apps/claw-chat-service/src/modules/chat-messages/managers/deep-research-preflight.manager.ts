import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { DeepResearchJobSize } from '@claw/shared-types';

import { BusinessException } from '../../../common/errors';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { DeepResearchFallbackModelClient } from '../clients/deep-research-fallback-model.client';
import { DeepResearchWalletClient } from '../clients/deep-research-wallet.client';
import { ModelSpeedManager } from './model-speed.manager';
import { ModelExposureClient } from '../clients/model-exposure.client';
import { ModelContextWindowClient } from '../clients/model-context-window.client';
import { ModelOutputLimitClient } from '../clients/model-output-limit.client';
import {
  DEEP_RESEARCH_ALLOWANCE_TOO_SMALL_CODE,
  DEEP_RESEARCH_MESSAGE_KEYS,
  DEEP_RESEARCH_MODEL_NOT_ALLOWED_CODE,
  DEEP_RESEARCH_WRITER_ALLOWANCE_EXHAUSTED_CODE,
} from '../constants/deep-research.constants';
import { DeepResearchReportLength } from '../enums/deep-research-report-length.enum';
import { AccessControlService } from '../services/access-control.service';
import type {
  DeepResearchPreflight,
  DeepResearchPreflightOptions,
  PreflightFacts,
  PreflightNumbers,
} from '../types/deep-research.types';
import { writerCreditRefusal } from '../utilities/deep-research-writer-credit.utility';
import {
  estimateReportTokens,
  modelWarnings,
  sectionsForWords,
} from '../utilities/deep-research-preflight.utility';

/**
 * The check before a Deep research job starts: can the chosen model do it, and can the user pay for the report in
 * tokens. The report is written by the user's own model through the token chokepoint, so it counts against their
 * daily and monthly limits. Nothing is spent here; a refusal comes before research-service is asked.
 *
 * When the full report does not fit, the answer carries `options` (N1): a smaller report the user may choose, and the
 * other writer models whose full report would fit. The user decides; nothing is shrunk or switched for them.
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
    @Optional() private readonly writers?: DeepResearchFallbackModelClient,
    // Absent: no speed is known, so no slow-streaming warning is ever shown.
    @Optional() private readonly speed?: ModelSpeedManager,
    // Absent: the credit allowance is not read here, and the reservation at the write step stays the gate.
    @Optional() private readonly wallet?: DeepResearchWalletClient,
  ) {}

  async check(
    userId: string,
    provider: string,
    model: string,
    reportLength: DeepResearchReportLength = DeepResearchReportLength.FULL,
  ): Promise<DeepResearchPreflight> {
    const [size, remainingTokens] = await Promise.all([
      this.accessControl.deepResearchSizeFor(userId),
      this.accessControl.remainingTokensFor(userId),
    ]);
    const facts = { ...(await this.factsOf(provider, model)), remainingTokens };
    const numbers = this.numbers(size, reportLength);
    const estimatedTokens = estimateReportTokens(facts, numbers);
    const fits = remainingTokens === null || remainingTokens >= estimatedTokens;
    return {
      provider,
      model,
      contextWindowTokens: facts.contextWindowTokens,
      maxOutputTokens: facts.maxOutputTokens,
      warnings: modelWarnings(facts, numbers),
      estimatedTokens,
      remainingTokens,
      fits,
      size,
      reportWords: numbers.reportWords,
      reportLength,
      smallerReport: this.smallerReportOf(size, facts, reportLength),
      options: fits
        ? null
        : await this.optionsFor({ userId, provider, model, size, facts, reportLength }),
    };
  }

  /** The same check, refusing with a clear code before anything is spent when the allowance cannot cover a report. */
  async assertCanWrite(
    userId: string,
    provider: string,
    model: string,
    reportLength: DeepResearchReportLength = DeepResearchReportLength.FULL,
  ): Promise<DeepResearchPreflight> {
    await this.assertModelUsable(userId, provider, model);
    await this.assertAllowanceOpen(userId, provider, model);
    const preflight = await this.check(userId, provider, model, reportLength);
    if (!preflight.fits) {
      this.logger.warn(
        `assertCanWrite: user=${userId} needs about ${String(preflight.estimatedTokens)} tokens, has ${String(preflight.remainingTokens)}`,
      );
      throw new BusinessException(
        'Your remaining AI allowance cannot cover a Deep research report with this model. Choose a smaller report or another model, or wait for your limit to reset.',
        DEEP_RESEARCH_ALLOWANCE_TOO_SMALL_CODE,
        HttpStatus.TOO_MANY_REQUESTS,
        DEEP_RESEARCH_MESSAGE_KEYS.allowanceTooSmall,
        {
          estimatedTokens: preflight.estimatedTokens,
          remainingTokens: preflight.remainingTokens,
          warnings: preflight.warnings,
          reportWords: preflight.reportWords,
          reportLength: preflight.reportLength,
          smallerReport: preflight.smallerReport,
          options: preflight.options,
        },
      );
    }
    return preflight;
  }

  /**
   * A job whose writer would be refused for the user's credit or free credit-model requests is never started: the
   * search is paid by the platform and the report would not be written (production, 2026-12-18). Only a definite
   * refusal stops the start; an unreadable wallet lets it through and the write step's reservation stays the gate.
   * Reads the wallet, holds and counts nothing.
   */
  private async assertAllowanceOpen(
    userId: string,
    provider: string,
    model: string,
  ): Promise<void> {
    const wallet = (await this.wallet?.read(userId)) ?? null;
    const refusal = wallet === null ? null : writerCreditRefusal(provider, wallet);
    if (refusal === null) {
      return;
    }
    this.logger.warn(
      `assertCanWrite: user=${userId} ${provider}/${model} would be refused at the write step (${refusal})`,
    );
    throw new BusinessException(
      'Your AI allowance for this model is used up, so the report could not be written. Choose an included model, add credit or upgrade your plan, or wait for your limit to reset.',
      DEEP_RESEARCH_WRITER_ALLOWANCE_EXHAUSTED_CODE,
      HttpStatus.TOO_MANY_REQUESTS,
      DEEP_RESEARCH_MESSAGE_KEYS.writerAllowanceExhausted,
      { reason: refusal },
    );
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

  private async factsOf(
    provider: string,
    model: string,
  ): Promise<Omit<PreflightFacts, 'remainingTokens'>> {
    const [contextWindowTokens, maxOutput] = await Promise.all([
      this.contextWindow.findContextWindowTokens(provider, model),
      this.outputLimit.find(provider, model),
    ]);
    return {
      contextWindowTokens,
      maxOutputTokens: maxOutput ?? null,
      tokensPerSecond: (await this.speed?.tokensPerSecond(provider, model)) ?? null,
    };
  }

  /**
   * The smaller report priced for this model, so the screen can offer it (only when `fits` is true) beside the full
   * report that did not fit. Null once the smaller report is the one being checked.
   */
  private smallerReportOf(
    size: DeepResearchJobSize,
    facts: PreflightFacts,
    reportLength: DeepResearchReportLength,
  ): DeepResearchPreflight['smallerReport'] {
    if (reportLength === DeepResearchReportLength.SMALL) {
      return null;
    }
    const small = this.numbers(size, DeepResearchReportLength.SMALL);
    const estimatedTokens = estimateReportTokens(facts, small);
    return {
      reportWords: small.reportWords,
      estimatedTokens,
      fits: facts.remainingTokens === null || facts.remainingTokens >= estimatedTokens,
    };
  }

  /** What to offer when this model's report does not fit besides the smaller report: the writers whose report would. */
  private async optionsFor(input: {
    userId: string;
    provider: string;
    model: string;
    size: DeepResearchJobSize;
    facts: PreflightFacts;
    reportLength: DeepResearchReportLength;
  }): Promise<DeepResearchPreflightOptions> {
    return { otherModels: await this.otherModels(input) };
  }

  /** The admin's writer models, other than this one, whose report of the same length fits the allowance. */
  private async otherModels(input: {
    userId: string;
    provider: string;
    model: string;
    size: DeepResearchJobSize;
    facts: PreflightFacts;
    reportLength: DeepResearchReportLength;
  }): Promise<DeepResearchPreflightOptions['otherModels']> {
    if (this.writers === undefined) {
      return [];
    }
    const numbers = this.numbers(input.size, input.reportLength);
    const fitting: DeepResearchPreflightOptions['otherModels'] = [];
    const candidates = await this.writers.usableWriters(input.userId, {
      provider: input.provider,
      model: input.model,
    });
    for (const candidate of candidates) {
      const facts = {
        ...(await this.factsOf(candidate.provider, candidate.model)),
        remainingTokens: input.facts.remainingTokens,
      };
      const estimatedTokens = estimateReportTokens(facts, numbers);
      if (facts.remainingTokens === null || facts.remainingTokens >= estimatedTokens) {
        fitting.push({ ...candidate, estimatedTokens });
      }
    }
    return fitting.sort((a, b) => a.estimatedTokens - b.estimatedTokens);
  }

  /** The report words of a plan size and length, and the section count that goes with them. */
  private numbers(
    size: DeepResearchJobSize,
    reportLength: DeepResearchReportLength,
  ): PreflightNumbers {
    const s = chatSettingsRegistry.settings;
    const fullWords = readChatSetting(
      this.settings,
      size === DeepResearchJobSize.LARGE
        ? s.deepResearchReportWordsLarge
        : s.deepResearchReportWords,
    );
    const reportWords =
      reportLength === DeepResearchReportLength.SMALL
        ? Math.min(fullWords, readChatSetting(this.settings, s.deepResearchReducedReportWords))
        : fullWords;
    return {
      reportWords,
      sectionOutputTokens: readChatSetting(this.settings, s.deepResearchSectionOutputTokens),
      windowPercent: readChatSetting(this.settings, s.deepResearchEvidenceWindowPercent),
      sections: sectionsForWords(
        readChatSetting(this.settings, s.deepResearchEstimatedSections),
        fullWords,
        reportWords,
      ),
      evidenceTokensPerSection: readChatSetting(
        this.settings,
        s.deepResearchEstimatedEvidenceTokens,
      ),
      warnSmallContextTokens: readChatSetting(this.settings, s.deepResearchWarnSmallContextTokens),
      warnSmallOutputTokens: readChatSetting(this.settings, s.deepResearchWarnSmallOutputTokens),
      warnSlowTokensPerSecond: readChatSetting(
        this.settings,
        s.deepResearchWarnSlowTokensPerSecond,
      ),
    };
  }
}
