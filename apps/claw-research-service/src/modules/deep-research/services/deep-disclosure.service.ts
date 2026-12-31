import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { BusinessException } from '../../../common/errors/business.exception';
import { deepDisclosureSettings } from '../../tunable-settings/settings/deep-disclosure.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import {
  DEEP_DISCLOSURE_CONSENT_CODE,
  DEEP_DISCLOSURE_CONSENT_MESSAGE_KEY,
  DEEP_DISCLOSURE_CREDENTIAL_CODE,
  DEEP_DISCLOSURE_CREDENTIAL_MESSAGE_KEY,
  DEEP_DISCLOSURE_DECISION,
  DEEP_DISCLOSURE_PURPOSE,
  DEEP_DISCLOSURE_RECIPIENTS,
  DEEP_DISCLOSURE_SCOPE,
  DEEP_DISCLOSURE_VERSION,
} from '../constants/deep-disclosure.constants';
import { DeepDisclosureCategory } from '../enums/deep-disclosure-category.enum';
import { ResearchDisclosureConsentRepository } from '../repositories/research-disclosure-consent.repository';
import {
  disclosureRevisionOf,
  disclosureTextsOf,
  findDisclosures,
  redactedInputOf,
} from '../utilities/deep-disclosure.utility';

import type { ResearchJob } from '../../../generated/prisma';
import type {
  DeepDisclosureCheck,
  DeepDisclosureDecision,
  DeepDisclosureInput,
  DeepDisclosureJobRef,
} from '../types/deep-disclosure.types';

/**
 * Consent before a research's text reaches an outside service (registry key
 * `research.deepJob.disclosureCheckEnabled`, off by default). The same local check runs at the start and again
 * before every slice; a credential is never sent, whatever the person agrees to.
 */
@Injectable()
export class DeepDisclosureService {
  constructor(
    private readonly consents: ResearchDisclosureConsentRepository,
    @Optional() private readonly reader?: CachedSettingsReader,
  ) {}

  enabled(): boolean {
    return readResearchSetting(this.reader, deepDisclosureSettings.disclosureCheckEnabled);
  }

  check(input: DeepDisclosureInput): DeepDisclosureCheck {
    const findings = findDisclosures(disclosureTextsOf(input));
    return {
      findings,
      revision: disclosureRevisionOf(input),
      recipients: DEEP_DISCLOSURE_RECIPIENTS,
      sendAsWrittenAllowed: findings.every(
        ({ category }) => category !== DeepDisclosureCategory.CREDENTIAL,
      ),
      redacted: redactedInputOf(input),
    };
  }

  /** Refuses a flagged start that carries a credential, or no consent for exactly this text. */
  assertStartAllowed(
    input: DeepDisclosureInput,
    decision: DeepDisclosureDecision | undefined,
  ): void {
    if (!this.enabled() || findDisclosures(disclosureTextsOf(input)).length === 0) {
      return;
    }
    const { sendAsWrittenAllowed, revision } = this.check(input);
    if (!sendAsWrittenAllowed) {
      throw new BusinessException(
        DEEP_DISCLOSURE_CREDENTIAL_MESSAGE_KEY,
        DEEP_DISCLOSURE_CREDENTIAL_CODE,
        HttpStatus.CONFLICT,
      );
    }
    if (decision?.revision !== revision) {
      throw new BusinessException(
        DEEP_DISCLOSURE_CONSENT_MESSAGE_KEY,
        DEEP_DISCLOSURE_CONSENT_CODE,
        HttpStatus.CONFLICT,
      );
    }
  }

  /** Writes the decision down. A failed write throws: nothing may leave without the record. */
  async record(
    job: DeepDisclosureJobRef,
    input: DeepDisclosureInput,
    decision: DeepDisclosureDecision | undefined,
  ): Promise<void> {
    if (!this.enabled() || decision === undefined) {
      return;
    }
    const { findings, revision } = this.check(input);
    if (findings.length === 0) {
      return;
    }
    await this.consents.record({
      userId: job.userId,
      jobId: job.id,
      inputHash: revision,
      scope: DEEP_DISCLOSURE_SCOPE,
      recipientCategories: DEEP_DISCLOSURE_RECIPIENTS,
      categories: [...new Set(findings.map(({ category }) => category))],
      purpose: DEEP_DISCLOSURE_PURPOSE,
      disclosureVersion: DEEP_DISCLOSURE_VERSION,
      locale: decision.locale,
      decision: DEEP_DISCLOSURE_DECISION,
    });
  }

  /** True while a stored consent for this job still counts: what the Withdraw button is shown for. */
  async hasActiveConsent(job: DeepDisclosureJobRef): Promise<boolean> {
    return (await this.consents.findActive(job.id, job.userId)) !== null;
  }

  /** Takes the consent back. The next check before anything is sent then fails for a flagged job. */
  async withdraw(job: DeepDisclosureJobRef, at: Date): Promise<void> {
    await this.consents.withdraw(job.id, job.userId, at);
  }

  /**
   * Before a slice sends anything out: unflagged text, or a stored consent for exactly this text. With the switch
   * off nothing new is asked, but a consent the person took back still counts as taken back.
   */
  async mayDispatch(job: ResearchJob): Promise<boolean> {
    const input = { topic: job.topic, questions: job.questions, focus: job.focus };
    if (findDisclosures(disclosureTextsOf(input)).length === 0) {
      return true;
    }
    if (!this.enabled()) {
      const latest = await this.consents.findLatest(job.id, job.userId);
      return (latest?.withdrawnAt ?? null) === null;
    }
    const revision = disclosureRevisionOf(input);
    const consent = await this.consents.findActive(job.id, job.userId, revision);
    return consent?.inputHash === revision;
  }
}
