import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  type DeepResearchLineFacts,
  DeepResearchPricePolicyVersion,
  type DeepResearchSettleCause,
} from '@claw/shared-types';

import { BusinessException } from '../../../common/errors';
import { DeepResearchAdmissionBilling } from '../../../generated/prisma';
import { SystemSettingService } from '../../system-settings/services/system-setting.service';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import {
  DEEP_RESEARCH_CUTOVER_SETTING_KEY,
  DEEP_RESEARCH_IMPLEMENTED_PRICE_POLICIES,
} from '../constants/deep-research-price-policy.constants';
import { type DeepResearchAdmissionRow } from '../types/deep-research-allowance.types';
import { type DeepResearchWalletFacts } from '../types/deep-research-wallet.types';
import { pricePolicyOf } from '../utilities/deep-research-decision.utility';

/**
 * Which price rule a Deep research request may use on this image. A rollback can put an image next to rows written
 * under a rule it does not have; it must leave their money alone and must not open the older rule again.
 */
@Injectable()
export class DeepResearchPricePolicyService {
  private readonly logger = new Logger(DeepResearchPricePolicyService.name);
  protected readonly implemented: readonly number[] = DEEP_RESEARCH_IMPLEMENTED_PRICE_POLICIES;

  constructor(
    private readonly systemSettings: SystemSettingService,
    private readonly tunables: CachedSettingsReader,
  ) {}

  /**
   * The rule a new job of this caller is charged by; null = the older rules, stored as no version. The caller names
   * the newest rule it can run, and one that names none never gets a job it would run by the wrong rule. The admin
   * switch must be on as well; it can never reach a rule this image does not have.
   */
  versionForNewJob(callerVersion: number | undefined): number | null {
    const newest = Math.max(...this.implemented);
    return newest > DeepResearchPricePolicyVersion.INCLUDED_OR_BOUGHT &&
      callerVersion !== undefined &&
      callerVersion >= newest &&
      this.isWalletRuleOn()
      ? newest
      : null;
  }

  /** Fails closed: a switch that cannot be read is off. */
  private isWalletRuleOn(): boolean {
    try {
      return this.tunables.get(authSettingsRegistry.settings.deepResearchWalletPolicyEnabled);
    } catch {
      return false;
    }
  }

  /**
   * True once the older rule is over. Read from the database on every start, never from the settings cache, so no
   * replica keeps admitting for the length of a cache; a failed read throws and the start fails.
   */
  async isOlderRuleOver(): Promise<boolean> {
    return (await this.systemSettings.find(DEEP_RESEARCH_CUTOVER_SETTING_KEY)) !== null;
  }

  /** Before an admitted row is answered again: a caller that cannot run its rule must not start the job. */
  assertCallerCanRun(row: DeepResearchAdmissionRow, callerVersion: number | undefined): void {
    this.assertImplemented(row);
    if (pricePolicyOf(row.pricePolicyVersion) > pricePolicyOf(callerVersion)) {
      throw this.mismatch(row);
    }
  }

  /**
   * Before a CONSUME writes anything. Money is kept only by an image that has the rule, for a caller that used the
   * same one; otherwise the job stays owed. A RELEASE is never checked: it can only return money.
   */
  assertConsumable(row: DeepResearchAdmissionRow, callerVersion: number | undefined): void {
    this.assertImplemented(row);
    if (pricePolicyOf(row.pricePolicyVersion) !== pricePolicyOf(callerVersion)) {
      throw this.mismatch(row);
    }
  }

  /**
   * A wallet job's kept money comes from why it ended and what each part used. A CONSUME without both is refused
   * before any write and stays owed. null = not a wallet job.
   */
  factsOf(
    row: DeepResearchAdmissionRow,
    input: {
      cause?: DeepResearchSettleCause;
      lines?: readonly DeepResearchLineFacts[];
      cancelledAt?: string;
    },
    now: Date,
  ): DeepResearchWalletFacts | null {
    if (row.billing !== DeepResearchAdmissionBilling.WALLET) return null;
    const { cause, lines } = input;
    if (cause !== undefined && lines !== undefined) {
      const cancelledAt = input.cancelledAt === undefined ? now : new Date(input.cancelledAt);
      return { cause, lines, cancelledAt };
    }
    this.logger.error(`no cause or no lines named; request=${row.requestId} stays owed`);
    throw new BusinessException(
      'This Deep research request cannot be settled without why it ended and what it used',
      'DEEP_RESEARCH_SETTLE_FACTS_MISSING',
      HttpStatus.CONFLICT,
    );
  }

  /** False for a row written under a rule this image does not have. */
  hasRuleOf(row: DeepResearchAdmissionRow): boolean {
    // WALLET belongs to a versioned rule: without a version there are no terms to settle it by.
    const unversionedWallet =
      row.billing === DeepResearchAdmissionBilling.WALLET && row.pricePolicyVersion === null;
    return this.implemented.includes(pricePolicyOf(row.pricePolicyVersion)) && !unversionedWallet;
  }

  private assertImplemented(row: DeepResearchAdmissionRow): void {
    if (this.hasRuleOf(row)) return;
    this.logger.error(
      `price rule ${String(row.pricePolicyVersion)} is not in this image; request=${row.requestId} is left untouched`,
    );
    throw new BusinessException(
      'This Deep research request was admitted under a price rule this version does not have',
      'DEEP_RESEARCH_PRICE_POLICY_UNKNOWN',
      HttpStatus.CONFLICT,
    );
  }

  private mismatch(row: DeepResearchAdmissionRow): BusinessException {
    this.logger.error(
      `caller named another price rule; request=${row.requestId} is left untouched`,
    );
    return new BusinessException(
      'This Deep research request was admitted under another price rule',
      'DEEP_RESEARCH_PRICE_POLICY_MISMATCH',
      HttpStatus.CONFLICT,
    );
  }
}
