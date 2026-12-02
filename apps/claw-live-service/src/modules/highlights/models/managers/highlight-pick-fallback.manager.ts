import { Injectable, Logger } from '@nestjs/common';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type {
  HighlightModelFailure,
  HighlightModelResult,
  HighlightPickedModelRequest,
} from '../../contracts/types/highlight-model.types';
import {
  HIGHLIGHT_FALLBACK_CHOOSE_ATTEMPTS,
  HIGHLIGHT_PICK_MAX_REPLACEMENTS,
} from '../constants/highlight-fallback.constants';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { HighlightPickReplacementRepository } from '../repositories/highlight-pick-replacement.repository';
import type {
  HighlightFallbackChoice,
  HighlightFallbackJobFacts,
  HighlightPickLevel,
  HighlightPickReplacementRecord,
} from '../types/highlight-fallback.types';
import { highlightRefused, highlightTransient } from '../utilities/highlight-call-failure.utility';
import {
  highlightFallbackKey,
  highlightLevelOf,
  highlightLevelRequestId,
  highlightPlainFailure,
  isHighlightLevelFailure,
} from '../utilities/highlight-fallback.utility';
import { assertHighlightModelRequest } from '../utilities/highlight-model-request.utility';
import { HighlightPickCandidateManager } from './highlight-pick-candidate.manager';
import { HighlightPickedCallManager } from './highlight-picked-call.manager';

/**
 * ADR-255. A pick that cannot get a usable reply, after chat's own retries and the one repair, is
 * replaced for the rest of the job instead of failing its unit: up to two replacements per pick,
 * each recorded (`highlight_pick_replacements`), each asked under its own request id
 * (`<id>:f1`, `<id>:f2`) so no money, record or dial count is shared with the failed attempt.
 *
 * Only a failure that is the pick's own (its provider, its model, an unusable reply) swaps the
 * model. A plan refusal, a quota, credits, a cap or an outage of chat, auth or the catalog never
 * does: another model would meet the same thing. The money rules of the model that is asked do not
 * change: a billed job pays only for a usable reply and the replacement costs no more than the
 * model it replaces; a Free job's replacement is paid by the platform inside its daily budgets.
 *
 * A recorded reply is replayed first, whichever model gave it, so a repeated request id never
 * dials a second time. All dials stay in the API role: the worker only sends the pick's request.
 */
@Injectable()
export class HighlightPickFallbackManager {
  private readonly logger = new Logger(HighlightPickFallbackManager.name);

  constructor(
    private readonly picked: HighlightPickedCallManager,
    private readonly calls: HighlightModelCallRepository,
    private readonly replacements: HighlightPickReplacementRepository,
    private readonly candidates: HighlightPickCandidateManager,
  ) {}

  async invoke<TReply>(
    request: HighlightPickedModelRequest<TReply>,
  ): Promise<HighlightModelResult<TReply>> {
    assertHighlightModelRequest(request);
    const facts = await this.replacements.jobFacts(request.jobId);
    // Nothing to replace for a job the picks of which are unknown: the pick is asked as it is.
    if (facts === null) return this.settled(await this.picked.invoke(request));
    const stored = await this.replacements.listForJob(request.jobId);
    const levels = this.levels(request, facts, stored);
    for (const level of levels) {
      const record = await this.calls.findByRequestId(
        highlightLevelRequestId(request.requestId, level.index),
      );
      if (record !== null)
        return this.settled(await this.picked.invoke(this.asked(request, level)));
    }
    return this.dial(request, facts, stored, levels);
  }

  /** The pick, then its replacements in order. */
  private levels<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    facts: HighlightFallbackJobFacts,
    stored: readonly HighlightPickReplacementRecord[],
  ): HighlightPickLevel[] {
    const pick = facts.picks.find((item) => item.position === request.position);
    const own = [...stored]
      .filter((row) => row.position === request.position)
      .sort((a, b) => a.sequence - b.sequence);
    return [
      highlightLevelOf(request, 0, pick?.supportsVision ?? false),
      ...own.map((row) => highlightLevelOf(row, row.sequence, row.supportsVision)),
    ];
  }

  private async dial<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    facts: HighlightFallbackJobFacts,
    stored: readonly HighlightPickReplacementRecord[],
    levels: HighlightPickLevel[],
  ): Promise<HighlightModelResult<TReply>> {
    const taken = this.takenModels(facts, stored, levels);
    let current = levels.at(-1) ?? highlightLevelOf(request, 0, false);
    let result = await this.picked.invoke(this.asked(request, current));
    while (isHighlightLevelFailure(result) && !request.signal.aborted) {
      const fault = result.pickFault ?? '';
      if (levels.length > HIGHLIGHT_PICK_MAX_REPLACEMENTS)
        return this.exhausted(request, current, result);
      let next: HighlightPickLevel | null;
      try {
        next = await this.replace(request, facts, { levels, taken, failed: result, fault });
      } catch (error: unknown) {
        // The catalog, the plan or a price could not be read: that is an outage, not "no model".
        if (error instanceof HighlightError) return highlightTransient(error.code);
        throw error;
      }
      if (next === null) return this.exhausted(request, current, result);
      levels.push(next);
      current = next;
      result = await this.picked.invoke(this.asked(request, current));
    }
    return this.settled(result);
  }

  /** Chooses and records the next replacement, or adopts the one another holder recorded first. */
  private async replace<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    facts: HighlightFallbackJobFacts,
    state: {
      levels: readonly HighlightPickLevel[];
      taken: Set<string>;
      failed: HighlightModelFailure;
      fault: string;
    },
  ): Promise<HighlightPickLevel | null> {
    const { levels, taken, fault } = state;
    const failed = levels.at(-1) ?? highlightLevelOf(request, 0, false);
    const sequence = levels.length;
    const pick = facts.picks.find((item) => item.position === request.position);
    for (let tries = 0; tries < HIGHLIGHT_FALLBACK_CHOOSE_ATTEMPTS; tries += 1) {
      const choice = await this.candidates.choose({
        facts,
        position: request.position,
        failed,
        faultCode: fault,
        needsVision: pick?.supportsVision ?? request.images.length > 0,
        size: {
          // The separator chat puts between the two prompts when it sizes its hold.
          promptChars: request.prompt.system.length + request.prompt.user.length + 1,
          imageCount: request.images.length,
          maxOutputTokens: request.maxOutputTokens,
        },
        taken,
      });
      if (choice === null) return null;
      const adopted = await this.record(request, facts, failed, choice, sequence, fault);
      if (adopted !== null) return adopted;
      // Another pick of this job took that model first: look for another.
      taken.add(highlightFallbackKey(choice));
    }
    return null;
  }

  private async record<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    facts: HighlightFallbackJobFacts,
    failed: HighlightPickLevel,
    choice: HighlightFallbackChoice,
    sequence: number,
    fault: string,
  ): Promise<HighlightPickLevel | null> {
    const created = await this.replacements.create({
      jobId: request.jobId,
      position: request.position,
      sequence,
      provider: choice.provider,
      model: choice.model,
      supportsVision: choice.supportsVision,
      replacedProvider: failed.provider,
      replacedModel: failed.model,
      reasonCode: fault,
      source: choice.source,
    });
    if (created) {
      this.logger.warn(
        `pick replaced jobId=${request.jobId} position=${String(request.position)} sequence=${String(sequence)} reason=${fault} source=${choice.source}`,
      );
      return highlightLevelOf(choice, sequence, choice.supportsVision);
    }
    // The sequence of this pick was written by another holder (a retry or a second replica): what
    // stands is the model every unit of this pick uses.
    const standing = (await this.replacements.listForJob(facts.jobId)).find(
      (row) => row.position === request.position && row.sequence === sequence,
    );
    return standing === undefined
      ? null
      : highlightLevelOf(standing, standing.sequence, standing.supportsVision);
  }

  /** Every model of the job that no replacement of this pick may be. */
  private takenModels(
    facts: HighlightFallbackJobFacts,
    stored: readonly HighlightPickReplacementRecord[],
    levels: readonly HighlightPickLevel[],
  ): Set<string> {
    return new Set(
      [...facts.picks, ...stored, ...levels].map((entry) => highlightFallbackKey(entry)),
    );
  }

  /** The request, asked of one level: its model and its own request id. */
  private asked<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    level: HighlightPickLevel,
  ): HighlightPickedModelRequest<TReply> {
    return {
      ...request,
      requestId: highlightLevelRequestId(request.requestId, level.index),
      provider: level.provider,
      model: level.model,
    };
  }

  /**
   * Nothing is left to ask. A provider failure that cannot be waited out by another model ends the
   * unit now (REFUSED) instead of holding it for the outage window; an unusable reply stays one.
   * Only the codes are logged, never provider text.
   */
  private exhausted<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    last: HighlightPickLevel,
    failure: HighlightModelFailure,
  ): HighlightModelResult<TReply> {
    this.logger.error(
      `no model could answer a pick jobId=${request.jobId} position=${String(request.position)} replacements=${String(last.index)} reason=${failure.pickFault ?? 'none'}`,
    );
    return failure.kind === HighlightModelResultKind.TRANSIENT
      ? highlightRefused(failure.errorCode)
      : highlightPlainFailure(failure);
  }

  /** What leaves the gateway never says why a pick failed. */
  private settled<TReply>(result: HighlightModelResult<TReply>): HighlightModelResult<TReply> {
    return isHighlightLevelFailure(result) ? highlightPlainFailure(result) : result;
  }
}
