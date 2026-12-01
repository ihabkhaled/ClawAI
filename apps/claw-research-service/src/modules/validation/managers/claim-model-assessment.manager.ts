import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import { waitAtMost } from '../../../common/utilities/wait-at-most.utility';
import { ResearchGovernanceSettingsService } from '../../governance/services/research-governance-settings.service';
import { runLedgerKey } from '../../governance/utilities/spend-cost.utility';
import { ClaimModelClient } from '../clients/claim-model.client';
import {
  CLAIM_MODEL_BUDGET_MS,
  CLAIM_MODEL_DEADLINE_MARGIN_MS,
  CLAIM_MODEL_LOOKUP_TIMEOUT_MS,
  CLAIM_MODEL_MIN_BUDGET_MS,
  CLAIM_MODEL_MIN_DEPTH,
  CLAIM_MODEL_MIN_SOURCES,
  CLAIM_MODEL_RUN_CAP_MICRO_USD,
  CLAIM_MODEL_SETTLE_MARGIN_MS,
} from '../constants/claim-model.constants';
import { ClaimModelOutcome } from '../enums/claim-model-outcome.enum';
import { ClaimModelLedgerRepository } from '../repositories/claim-model-ledger.repository';
import { toValidationItem } from '../utilities/bundle-validation.utility';
import {
  addModelCall,
  NO_MODEL_SPEND,
  worstCaseModelCost,
} from '../utilities/claim-model-cost.utility';
import { confirmedPairsOf, proposedPairsOf } from '../utilities/claim-model-parse.utility';
import { proposePrompt, verifyPrompt } from '../utilities/claim-model-prompt.utility';
import { modelSentencesOf } from '../utilities/claim-model-sentences.utility';
import type {
  ClaimModelCall,
  ClaimModelRunInput,
  ClaimModelRunResult,
  ClaimModelSession,
  ModelPrompt,
  ModelSentence,
} from '../types/claim-model.types';

/**
 * Compares sources with a model (ADR-252) so claims without a figure, and
 * sources in other languages, can be matched. Bounded: only runs admitted at
 * depth 2 or more, at most two calls to the one model an admin chose, a fixed
 * share of the run's time, a per-run and a platform daily cost limit, the cost
 * on the run's ledger row. Never throws: any failure, limit or doubt gives no
 * pairs, and validation stays what code alone says. The model only names
 * sentence ids; code builds every claim from the sources' own sentences.
 */
@Injectable()
export class ClaimModelAssessmentManager {
  private readonly logger = new Logger(ClaimModelAssessmentManager.name);

  constructor(
    private readonly client: ClaimModelClient,
    private readonly ledger: ClaimModelLedgerRepository,
    private readonly settings: ResearchGovernanceSettingsService,
  ) {}

  async compare(input: ClaimModelRunInput): Promise<ClaimModelRunResult> {
    const startedAt = Date.now();
    const budgetMs = Math.min(
      CLAIM_MODEL_BUDGET_MS,
      input.deadlineAt - startedAt - CLAIM_MODEL_DEADLINE_MARGIN_MS,
    );
    if (input.depth === null || input.depth < CLAIM_MODEL_MIN_DEPTH) {
      return this.nothing(ClaimModelOutcome.TOO_SHALLOW);
    }
    if (budgetMs < CLAIM_MODEL_MIN_BUDGET_MS) {
      return this.report(this.nothing(ClaimModelOutcome.NO_TIME), startedAt);
    }
    try {
      // The calls end a little before the outer bound, so their cost is booked and reported.
      const callsEndAt = startedAt + budgetMs - CLAIM_MODEL_SETTLE_MARGIN_MS;
      const waited = await waitAtMost(this.run(input, callsEndAt), budgetMs);
      const result = waited.done ? waited.value : this.nothing(ClaimModelOutcome.FAILED);
      return this.report(result, startedAt);
    } catch (error) {
      this.logger.warn(
        `research.claim_model failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return this.report(this.nothing(ClaimModelOutcome.FAILED), startedAt);
    }
  }

  private async run(input: ClaimModelRunInput, endsAt: number): Promise<ClaimModelRunResult> {
    const topic = [input.bundle.intent, ...input.queries].join('\n');
    const sentences = modelSentencesOf(input.bundle.items.map(toValidationItem), topic);
    if (new Set(sentences.map((sentence) => sentence.clusterId)).size < CLAIM_MODEL_MIN_SOURCES) {
      return this.nothing(ClaimModelOutcome.TOO_FEW_SOURCES);
    }
    const session = await this.open(input, endsAt);
    if (typeof session === 'string') {
      return this.nothing(session);
    }
    try {
      return await this.ask(session, input.bundle.intent, sentences);
    } finally {
      await this.settle(session);
    }
  }

  /** The chosen model, priced, within both limits and with its worst case held; or why not. */
  private async open(
    input: ClaimModelRunInput,
    endsAt: number,
  ): Promise<ClaimModelSession | ClaimModelOutcome> {
    const lookup = (): number => this.timeLeft(endsAt, CLAIM_MODEL_LOOKUP_TIMEOUT_MS);
    const candidate = await this.client.candidate(lookup());
    if (candidate === null) {
      return ClaimModelOutcome.NOT_CONFIGURED;
    }
    const { settings, plans } = await this.settings.current();
    if (settings.claimCheckDailyCapMicroUsd <= 0) {
      return ClaimModelOutcome.SWITCHED_OFF;
    }
    const choice = await this.client.choice(candidate, lookup());
    if (choice === null) {
      return ClaimModelOutcome.UNPRICED;
    }
    const worst = worstCaseModelCost(choice);
    if (worst > CLAIM_MODEL_RUN_CAP_MICRO_USD) {
      return ClaimModelOutcome.TOO_DEAR;
    }
    const connection = await this.client.connection(choice.connector, lookup());
    if (connection === null) {
      return ClaimModelOutcome.FAILED;
    }
    const ledgerKey = runLedgerKey(input.runId);
    const refused = await this.ledger.hold({
      userId: input.userId,
      ledgerKey,
      worstCaseMicroUsd: worst,
      dailyCapMicroUsd: settings.claimCheckDailyCapMicroUsd,
      planBudgets: new Map(plans.map((plan) => [plan.planSlug, plan.monthlyBudgetMicroUsd])),
      now: new Date(),
    });
    return (
      refused ?? {
        choice,
        connection,
        ledgerKey,
        heldMicroUsd: worst,
        endsAt,
        spend: NO_MODEL_SPEND,
      }
    );
  }

  /** The two calls: propose pairs, then check each one again. Only what both agree on is kept. */
  private async ask(
    session: ClaimModelSession,
    question: string,
    sentences: readonly ModelSentence[],
  ): Promise<ClaimModelRunResult> {
    const nonce = randomUUID();
    const first = await this.dial(session, proposePrompt(question, sentences, nonce));
    const proposals = first.content === null ? null : proposedPairsOf(first.content, sentences);
    if (proposals === null) {
      return this.result(session, ClaimModelOutcome.FAILED, sentences.length);
    }
    if (proposals.length === 0) {
      return this.result(session, ClaimModelOutcome.COMPARED, sentences.length);
    }
    const second = await this.dial(session, verifyPrompt(proposals, nonce));
    const pairs = second.content === null ? null : confirmedPairsOf(second.content, proposals);
    return pairs === null
      ? this.result(session, ClaimModelOutcome.FAILED, sentences.length, proposals.length)
      : {
          ...this.result(session, ClaimModelOutcome.COMPARED, sentences.length, proposals.length),
          pairs,
        };
  }

  private async dial(session: ClaimModelSession, prompt: ModelPrompt): Promise<ClaimModelCall> {
    const remaining = session.endsAt - Date.now();
    if (remaining <= 0) {
      return { content: null };
    }
    const reply = await this.client.complete(session.choice, session.connection, prompt, remaining);
    session.spend = addModelCall(session.spend, session.choice, prompt, reply);
    return reply;
  }

  private async settle(session: ClaimModelSession): Promise<void> {
    try {
      await this.ledger.settle(session.ledgerKey, session.heldMicroUsd, session.spend);
    } catch (error) {
      // The hold stays on the row and expires; the amounts are logged so they are not lost.
      this.logger.error(
        `research.claim_model cost not booked key=${session.ledgerKey} calls=${String(session.spend.calls)} ` +
          `costMicroUsd=${String(session.spend.costMicroUsd)}: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  private timeLeft(endsAt: number, ceiling: number): number {
    return Math.max(1, Math.min(ceiling, endsAt - Date.now()));
  }

  private result(
    session: ClaimModelSession,
    outcome: ClaimModelOutcome,
    sentences: number,
    proposed = 0,
  ): ClaimModelRunResult {
    return { outcome, pairs: [], spend: session.spend, sentences, proposed };
  }

  private nothing(outcome: ClaimModelOutcome): ClaimModelRunResult {
    return { outcome, pairs: [], spend: NO_MODEL_SPEND, sentences: 0, proposed: 0 };
  }

  /** One line of counts and enums: never a sentence, a question or a model's words. */
  private report(result: ClaimModelRunResult, startedAt: number): ClaimModelRunResult {
    const { spend } = result;
    this.logger.log(
      `research.claim_model outcome=${result.outcome} sentences=${String(result.sentences)} ` +
        `proposed=${String(result.proposed)} confirmed=${String(result.pairs.length)} calls=${String(spend.calls)} ` +
        `tokensIn=${String(spend.inputTokens)} tokensOut=${String(spend.outputTokens)} ` +
        `costMicroUsd=${String(spend.costMicroUsd)} ms=${String(Date.now() - startedAt)}`,
    );
    return result;
  }
}
