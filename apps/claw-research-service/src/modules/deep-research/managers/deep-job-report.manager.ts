import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { ResearchGovernanceSettingsService } from '../../governance/services/research-governance-settings.service';
import { runLedgerKey } from '../../governance/utilities/spend-cost.utility';
import { ClaimModelClient } from '../../validation/clients/claim-model.client';
import { ClaimModelLedgerRepository } from '../../validation/repositories/claim-model-ledger.repository';
import {
  addModelCall,
  modelCostMicroUsd,
  NO_MODEL_SPEND,
} from '../../validation/utilities/claim-model-cost.utility';
import {
  DEEP_JOB_REPORT_CALL_TIMEOUT_MS,
  DEEP_JOB_REPORT_CAP_MICRO_USD,
  DEEP_JOB_REPORT_LOOKUP_TIMEOUT_MS,
  DEEP_JOB_REPORT_MAX_OUTPUT_TOKENS,
  DEEP_JOB_REPORT_MIN_SOURCES,
} from '../constants/deep-job-report.constants';
import { DeepJobReportStatus } from '../enums/deep-job-report-status.enum';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { reportContentOf } from '../utilities/deep-job-report-parse.utility';
import { reportMaterialOf, reportPrompt } from '../utilities/deep-job-report-prompt.utility';
import type { ResearchJob } from '../../../generated/prisma';
import type { EvidenceBundle } from '../../research/types/evidence-bundle.types';
import type { ClaimModelSpend, ModelPrompt } from '../../validation/types/claim-model.types';
import type {
  DeepJobReport,
  DeepJobReportMaterial,
  DeepJobReportSession,
} from '../types/deep-research.types';

/**
 * Writes the report of a finished job with the model an admin gave the research
 * assistant role (empty role or a daily cap of 0 = no report). The worst-case
 * cost is held on the job's ledger row BEFORE the one call and the real cost is
 * booked after. It runs after the result is saved and only ever writes the report
 * and its cost, so a failure leaves the job as it was. Never logs model text.
 */
@Injectable()
export class DeepJobReportManager {
  private readonly logger = new Logger(DeepJobReportManager.name);

  constructor(
    private readonly jobs: ResearchJobRepository,
    private readonly client: ClaimModelClient,
    private readonly ledger: ClaimModelLedgerRepository,
    private readonly governance: ResearchGovernanceSettingsService,
  ) {}

  /** Never throws and never keeps the worker waiting. */
  writeInBackground(job: ResearchJob, bundle: EvidenceBundle): void {
    void this.write(job, bundle).catch((error: unknown) => {
      this.logger.warn(`research.deep report failed job=${job.id}: ${describeErrorForLog(error)}`);
    });
  }

  async write(job: ResearchJob, bundle: EvidenceBundle): Promise<void> {
    const material = reportMaterialOf(bundle);
    if (material.length < DEEP_JOB_REPORT_MIN_SOURCES) {
      return;
    }
    const prompt = reportPrompt(job, material, randomUUID());
    const session = await this.open(job, prompt);
    if (session === null) {
      return;
    }
    let spend = NO_MODEL_SPEND;
    let report: DeepJobReport = { status: DeepJobReportStatus.UNAVAILABLE };
    try {
      await this.jobs.saveReport(job.id, { status: DeepJobReportStatus.WRITING }, 0);
      const reply = await this.client.complete(
        session.choice,
        session.connection,
        prompt,
        DEEP_JOB_REPORT_CALL_TIMEOUT_MS,
        DEEP_JOB_REPORT_MAX_OUTPUT_TOKENS,
      );
      spend = addModelCall(spend, session.choice, prompt, reply, DEEP_JOB_REPORT_MAX_OUTPUT_TOKENS);
      report = this.reportOf(reply.content, material, session.choice.model);
    } finally {
      await this.settle(session, spend);
    }
    await this.jobs.saveReport(job.id, report, spend.costMicroUsd);
    this.logger.log(
      `research.deep report job=${job.id} status=${report.status} sources=${String(material.length)} ` +
        `costMicroUsd=${String(spend.costMicroUsd)}`,
    );
  }

  /** The chosen model, priced, within both limits and with its worst case held; else null. */
  private async open(job: ResearchJob, prompt: ModelPrompt): Promise<DeepJobReportSession | null> {
    const candidate = await this.client.candidate(DEEP_JOB_REPORT_LOOKUP_TIMEOUT_MS);
    const { settings, plans } = await this.governance.current();
    if (candidate === null || settings.claimCheckDailyCapMicroUsd <= 0) {
      return null;
    }
    const choice = await this.client.choice(candidate, DEEP_JOB_REPORT_LOOKUP_TIMEOUT_MS);
    if (choice === null) {
      return null;
    }
    // One token per character is the upper estimate.
    const worst = modelCostMicroUsd(
      choice,
      prompt.system.length + prompt.user.length,
      DEEP_JOB_REPORT_MAX_OUTPUT_TOKENS,
    );
    if (worst > DEEP_JOB_REPORT_CAP_MICRO_USD) {
      return null;
    }
    const connection = await this.client.connection(
      choice.connector,
      DEEP_JOB_REPORT_LOOKUP_TIMEOUT_MS,
    );
    if (connection === null) {
      return null;
    }
    const ledgerKey = runLedgerKey(job.runId);
    const refused = await this.ledger.hold({
      userId: job.userId,
      ledgerKey,
      worstCaseMicroUsd: worst,
      dailyCapMicroUsd: settings.claimCheckDailyCapMicroUsd,
      planBudgets: new Map(plans.map((plan) => [plan.planSlug, plan.monthlyBudgetMicroUsd])),
      now: new Date(),
    });
    if (refused !== null) {
      this.logger.log(`research.deep report skipped job=${job.id} reason=${refused}`);
      return null;
    }
    return { choice, connection, ledgerKey, heldMicroUsd: worst };
  }

  private reportOf(
    reply: string | null,
    material: readonly DeepJobReportMaterial[],
    model: string,
  ): DeepJobReport {
    const content = reply === null ? null : reportContentOf(reply, material);
    return content === null
      ? { status: DeepJobReportStatus.UNAVAILABLE }
      : {
          status: DeepJobReportStatus.READY,
          model,
          generatedAt: new Date().toISOString(),
          ...content,
        };
  }

  private async settle(session: DeepJobReportSession, spend: ClaimModelSpend): Promise<void> {
    try {
      await this.ledger.settle(session.ledgerKey, session.heldMicroUsd, spend);
    } catch (error) {
      // The hold stays on the row and expires; the amount is logged so it is not lost.
      this.logger.error(
        `research.deep report cost not booked key=${session.ledgerKey} ` +
          `costMicroUsd=${String(spend.costMicroUsd)}: ${describeErrorForLog(error)}`,
      );
    }
  }
}
