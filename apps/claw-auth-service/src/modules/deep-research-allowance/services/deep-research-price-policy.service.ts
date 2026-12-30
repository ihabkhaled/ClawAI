import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { DeepResearchPricePolicyVersion } from '@claw/shared-types';

import { BusinessException } from '../../../common/errors';
import { DeepResearchAdmissionBilling } from '../../../generated/prisma';
import { SystemSettingService } from '../../system-settings/services/system-setting.service';
import {
  DEEP_RESEARCH_CUTOVER_SETTING_KEY,
  DEEP_RESEARCH_IMPLEMENTED_PRICE_POLICIES,
} from '../constants/deep-research-price-policy.constants';
import { type DeepResearchAdmissionRow } from '../types/deep-research-allowance.types';
import { pricePolicyOf } from '../utilities/deep-research-decision.utility';

/**
 * Which price rule a Deep research request may use on this image. A rollback can put an image next to rows written
 * under a rule it does not have; it must leave their money alone and must not open the older rule again.
 */
@Injectable()
export class DeepResearchPricePolicyService {
  private readonly logger = new Logger(DeepResearchPricePolicyService.name);
  protected readonly implemented: readonly number[] = DEEP_RESEARCH_IMPLEMENTED_PRICE_POLICIES;

  constructor(private readonly systemSettings: SystemSettingService) {}

  /**
   * The rule a new job of this caller is charged by; null = the older rules, stored as no version. The caller names
   * the newest rule it can run, and one that names none never gets a job it would run by the wrong rule.
   */
  versionForNewJob(callerVersion: number | undefined): number | null {
    const newest = Math.max(...this.implemented);
    return newest > DeepResearchPricePolicyVersion.INCLUDED_OR_BOUGHT &&
      callerVersion !== undefined &&
      callerVersion >= newest
      ? newest
      : null;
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
   * A wallet job's kept money comes from what it spent. A CONSUME that says nothing would keep the whole budget, so
   * it is refused before any write and stays owed.
   */
  assertSpendNamed(row: DeepResearchAdmissionRow, spentMicroUsd: number | undefined): void {
    const needed =
      row.billing === DeepResearchAdmissionBilling.WALLET && typeof row.budgetMicroUsd === 'bigint';
    if (!needed || spentMicroUsd !== undefined) return;
    this.logger.error(`no spend named; request=${row.requestId} stays owed`);
    throw new BusinessException(
      'This Deep research request cannot be settled without what it spent',
      'DEEP_RESEARCH_SPEND_MISSING',
      HttpStatus.CONFLICT,
    );
  }

  private assertImplemented(row: DeepResearchAdmissionRow): void {
    const version = pricePolicyOf(row.pricePolicyVersion);
    // WALLET belongs to a versioned rule: without a version there are no terms to settle it by.
    const unversionedWallet =
      row.billing === DeepResearchAdmissionBilling.WALLET && row.pricePolicyVersion === null;
    if (this.implemented.includes(version) && !unversionedWallet) return;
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
