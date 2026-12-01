import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { z } from 'zod';

import {
  EVIDENCE_GAP_BRIEF_NOTE,
  EVIDENCE_GAP_EMPTY_CODE,
  EVIDENCE_GAP_FAILED_CODE,
  EVIDENCE_GAP_FOUND_CODE,
  EVIDENCE_GAP_RESEARCH_CODE,
  EVIDENCE_GAP_SPEND_CODE,
  VERDICT_EXCERPT_MAX_CHARS,
} from '../constants/evidence-gap.constants';
import {
  CRITIC_STAGE,
  GENERATION_ATTEMPT_MAX_MS,
  JUDGE_STAGE,
  MAX_GENERATION_ROUNDS,
} from '../constants/generation.constants';
import {
  HEALTH_CACHE_TTL_MS,
  HEALTH_WINDOW_MS,
  RESEARCH_ATTEMPTS,
} from '../constants/healing.constants';
import { ThreadFailureClass, ThreadHealingStrategy } from '@claw/shared-types';
import { backoffDelayMs } from '../utilities/backoff-delay.utility';
import {
  AUTHOR_CANDIDATE_VOTE_REPLY_SHAPE,
  REVIEW_REPLY_SHAPE,
  VOTE_REPLY_SHAPE,
} from '../constants/healing-notes.constants';
import { AUTHOR_REPLY_SHAPE } from '../constants/author-prompt.constants';
import { ThreadGenerationStage } from '../../../generated/prisma';
import { ChatModelClient, type ChatModelResponse } from '../../models/chat-model.client';
import { ResearchClient, type ResearchEvidence } from '../../research/research.client';
import { resolveAuthorConsensus } from '../utilities/author-consensus.utility';
import { buildReviewSystemPrompt } from '../utilities/review-prompt.utility';
import { GenerationJobsRepository } from '../repositories/generation-jobs.repository';
import { abortReasonToError } from '../utilities/abort-reason-error.utility';
import { GenerationAttemptTimeoutError } from '../utilities/generation-attempt-timeout.error';
import { ThreadGenerationCancelledError } from '../utilities/thread-generation-cancelled.error';
import { ThreadGenerationLeaseLostError } from '../utilities/thread-generation-lease-lost.error';
import { stableJson } from '../utilities/stable-json.utility';
import { normalizeAuthorOutput } from '../utilities/normalize-author-output.utility';
import { parseModelJson } from '../utilities/parse-model-json.utility';
import { ReviewerRole } from '../types/reviewer-role.enum';
import { StepRecorder } from '../services/step-recorder.service';
import { GenerationSpendSyncService } from '../services/generation-spend-sync.service';
import {
  DeterministicGenerationError,
  isDeterministicGenerationError,
} from '../utilities/deterministic-generation.error';
import { parseStepError } from '../utilities/parse-step-error.utility';
import { buildAuthorSystemPrompt } from '../utilities/author-prompt.utility';
import { buildSharedMaterial } from '../utilities/shared-material.utility';
import { createHealingBudget, isOverSpendCeiling } from '../utilities/healing-budget.utility';
import { splitBlockers } from '../utilities/classify-blocker.utility';
import {
  hasLimitationsSection,
  normalizeAcceptedGaps,
  splitAcceptedBlockers,
} from '../utilities/accepted-gaps.utility';
import {
  ACCEPTED_GAP_WAIVED_CODE,
  ACCEPTED_GAPS_CODE,
  ACCEPTED_GAPS_EXCERPT_MAX_CHARS,
  LIMITATIONS_MISSING_BRIEF,
  LIMITATIONS_MISSING_CODE,
} from '../constants/accepted-gaps.constants';
import { candidateKey } from '../utilities/healing-candidates.utility';
import {
  acceptedGapsDataBlock,
  sanitizeGapForPrompt,
} from '../utilities/accepted-gaps-prompt.utility';
import { combineQueryResults } from '../utilities/research-bundle.utility';
import {
  buildBriefResearchQueries,
  buildEvidenceGapQueries,
  buildFallbackResearchQueries,
  buildResearchQueries,
  localQueryLocales,
} from '../utilities/research-query.utility';
import { conversationSeed } from '../utilities/article-brief-prompt.utility';
import {
  evidenceItemTexts,
  ownerProofTexts,
  readResearchRequests,
  scrubResearchQuery,
  sharedAttachmentTexts,
  sharedSourceTexts,
} from '../utilities/model-research-queries.utility';
import { ResearchWorkspace } from '../utilities/research-workspace';
import { quotedCitationsOf, unverifiedQuotes } from '../utilities/citation-quotes.utility';
import {
  CITATION_QUOTE_BRIEF,
  CITATION_QUOTE_NOT_FOUND_CODE,
  CITATION_QUOTE_REPORTED_MAX,
  CITATION_QUOTE_UNVERIFIED_CODE,
  CITATION_VERIFY_MAX_PER_REQUEST,
} from '../constants/citation-quotes.constants';
import type { QuoteCheck, QuotedCitation } from '../types/citation-quotes.types';
import type { ResearchPassKind } from '../types/research-requests.types';
import { researchQueryStep } from '../utilities/research-query-step.utility';
import { runResearchQueries } from '../utilities/research-runner.utility';
import { mergeEvidenceBundles } from '../utilities/evidence-merge.utility';
import { blockedReviewCode, serializeVerdict } from '../utilities/review-verdict.utility';
import { waitBeforeRetry } from '../utilities/wait-before-retry.utility';
import { citationTable } from '../utilities/citation-table.utility';
import { RoleHealer } from './role-healer';
import type { ResearchPassBase } from '../types/research-queries.types';
import { ArticleFormatter } from './article-formatter';
import type { ResearchLocale } from '../types/article-brief.types';
import { ArticleBriefPlanner } from './article-brief-planner';
import { TopicReader } from './topic-reader';
import { TOPIC_PART_EVIDENCE_HASH } from '../constants/topic-reading.constants';
import type { CandidateHealth, RolePrompt } from '../types/healing.types';
import {
  NON_RETRYABLE_STEP_CODES,
  STEP_FALLBACK_ERROR_CODE,
  STEP_FALLBACK_SKIPPED_CODE,
  STEP_RESUMED_CODE,
} from '../constants/step-recorder.constants';
import { roleStepInfo } from '../utilities/role-step.utility';
import {
  type AuthorDraft,
  authorDraftSchema,
  checkpointBundleSchema,
  type GenerationPipelineInput,
  type GenerationPipelineResult,
  type GenerationRoundContext,
  type GenerationRoundOutcome,
  type ModelRole,
  modelRoleSchema,
  reviewSchemaForCandidateCount,
  type ReviewStageResult,
  type ReviewStageSpec,
  type StructuredReview,
} from '../types/generation-pipeline.types';
import {
  revisionAuthorResponseSchema,
  type RevisionAuthorVote,
  type RevisionCandidateVote,
  revisionCandidateVoteResponseSchema,
} from '../types/revision-review.types';
import { evaluateRevisionReview, revisionDraftHash } from '../utilities/revision-review.utility';
import type {
  AuthorCandidateReviewContext,
  AuthorConsensusResult,
} from '../types/author-consensus.types';

@Injectable()
export class GenerationPipelineManager {
  private readonly logger = new Logger(GenerationPipelineManager.name);
  private readonly healer: RoleHealer;
  private readonly formatter: ArticleFormatter;
  private readonly briefPlanner: ArticleBriefPlanner;
  private readonly topicReader: TopicReader;
  /** The article subject the planner named, per job attempt, for the evidence-gap queries. */
  private readonly researchSubjects = new WeakMap<GenerationPipelineInput, string>();
  /** The language and country of each local query of a job's first research pass. */
  private readonly researchLocales = new WeakMap<
    GenerationPipelineInput,
    Map<string, ResearchLocale>
  >();
  /** Which research run each source of a job attempt came from: the bundle merges several (ADR-243). */
  private readonly sourceRuns = new WeakMap<GenerationPipelineInput, Map<string, string>>();
  /** The bounds of each job attempt's shared research workspace (ADR-244). */
  private readonly workspaces = new WeakMap<GenerationPipelineInput, ResearchWorkspace>();
  /** The model that really answered each review, per job attempt: a fallback is named, not hidden. */
  private readonly reviewerModels = new WeakMap<
    GenerationPipelineInput,
    Map<string, { provider: string; model: string }>
  >();
  private healthCache:
    { value: ReadonlyMap<string, CandidateHealth>; expiresAt: number } | undefined;

  constructor(
    private readonly research: ResearchClient,
    private readonly models: ChatModelClient,
    private readonly jobs: GenerationJobsRepository,
    private readonly recorder: StepRecorder,
    private readonly spendSync: GenerationSpendSyncService,
  ) {
    this.healer = new RoleHealer({
      generate: (request) => this.models.generate(request),
      record: (jobId, step) => this.recorder.record(jobId, step),
      recordSpend: (jobId, budgetId, microUsd) => this.recordSpend(jobId, budgetId, microUsd),
      throwIfCancelled: (input) => this.throwIfCancelled(input),
      loadHealth: () => this.loadHealth(),
      loadDemoted: (jobId, roleId) => this.loadDemoted(jobId, roleId),
      loadSuccessful: (jobId, roleId) => this.loadSuccessful(jobId, roleId),
      wait: waitBeforeRetry,
      windowTokens: (provider, model) => this.models.contextWindowTokens(provider, model),
      now: () => Date.now(),
      random: () => Math.random(),
    });
    this.formatter = new ArticleFormatter({
      call: (input, budget, spec) => this.healer.call(input, budget, spec),
      record: (jobId, step) => this.recorder.record(jobId, step),
      spentMicroUsd: (jobId) => this.jobs.readSpentMicroUsd(jobId),
    });
    this.briefPlanner = new ArticleBriefPlanner({
      call: (input, budget, spec) => this.healer.call(input, budget, spec),
      spentMicroUsd: (jobId) => this.jobs.readSpentMicroUsd(jobId),
    });
    this.topicReader = new TopicReader({
      call: (input, budget, spec) => this.healer.call(input, budget, spec),
      spentMicroUsd: (jobId) => this.jobs.readSpentMicroUsd(jobId),
      windowTokens: (provider, model) => this.models.contextWindowTokens(provider, model),
      record: (jobId, step) => this.recorder.record(jobId, step),
      loadPart: async (jobId, roleId, inputHash) => {
        const saved = await this.jobs.findCommunication(
          jobId,
          roleId,
          1,
          TOPIC_PART_EVIDENCE_HASH,
          inputHash,
        );
        const notes = (saved as { notes?: unknown } | null)?.notes;
        return typeof notes === 'string' ? notes : null;
      },
      savePart: async (input, roleId, inputHash, response, notes) => {
        const saved = await this.jobs.saveCommunication({
          jobId: input.jobId,
          attempt: input.attempt,
          role: roleId,
          round: 1,
          inputHash,
          evidenceHash: TOPIC_PART_EVIDENCE_HASH,
          response,
          output: { notes },
        });
        if (!saved) throw new ThreadGenerationLeaseLostError();
      },
      hash: (value) => this.hash(value),
    });
  }

  async generate(input: GenerationPipelineInput): Promise<GenerationPipelineResult> {
    const checked = { ...this.validateRoles(input), healingBudget: createHealingBudget(input) };
    await this.noteSkippedFallbacks(input, checked);
    return this.withAttemptCeiling(checked, (job) => this.runGenerate(job));
  }

  /**
   * One attempt gets a fixed time budget. Its signal joins the job's own, so every model call
   * in flight, parallel votes included, stops when the budget is spent or the job is cancelled.
   */
  private async withAttemptCeiling<T>(
    job: GenerationPipelineInput,
    run: (bounded: GenerationPipelineInput) => Promise<T>,
  ): Promise<T> {
    const ceiling = new AbortController();
    const timer = setTimeout(() => {
      ceiling.abort(new GenerationAttemptTimeoutError());
    }, GENERATION_ATTEMPT_MAX_MS);
    const signal = job.signal ? AbortSignal.any([job.signal, ceiling.signal]) : ceiling.signal;
    try {
      return await run({ ...job, signal });
    } finally {
      clearTimeout(timer);
    }
  }

  private async runGenerate(unread: GenerationPipelineInput): Promise<GenerationPipelineResult> {
    // A topic too long for the models is read in parts first; every stage below sees the notes.
    const job = await this.topicReader.read(unread);
    const evidence = await this.resolveEvidence(job);
    const evidenceItems = this.evidenceItems(evidence.bundle);
    await this.throwIfCancelled(job);
    let context = this.roundContext(job, evidence, evidenceItems);
    let revisionBrief = '';
    await this.recordAcceptedGaps(job);

    for (let round = 1; round <= MAX_GENERATION_ROUNDS; round += 1) {
      const outcome = await this.runRound(context, round, revisionBrief);
      if (outcome.kind === 'passed') return outcome.result;
      revisionBrief = outcome.revisionBrief;
      context = outcome.context ?? context;
      if (round >= MAX_GENERATION_ROUNDS) continue;
      const reopened = await this.reopenResearch(context, round, outcome);
      context = reopened.context;
      revisionBrief += reopened.briefNote;
    }
    // Replaying the same completed model replies cannot improve a rejected draft. End this job
    // here; an owner retry keeps research but must get fresh model work.
    throw new DeterministicGenerationError(
      'Generation did not pass consensus and reviews in three rounds',
    );
  }

  private roundContext(
    job: GenerationPipelineInput,
    evidence: ResearchEvidence,
    evidenceItems: Map<string, string>,
  ): GenerationRoundContext {
    return {
      job,
      evidence,
      evidenceItems,
      sharedMaterial: buildSharedMaterial(job, evidence.bundle),
    };
  }

  private workspaceOf(job: GenerationPipelineInput): ResearchWorkspace {
    const known = this.workspaces.get(job);
    if (known) return known;
    const created = new ResearchWorkspace(Date.now());
    this.workspaces.set(job, created);
    return created;
  }

  /** The model-written requests that may be searched for this job (ADR-244). */
  private acceptRequests(context: GenerationRoundContext, requests: readonly string[]): string[] {
    const { job, evidence } = context;
    return this.workspaceOf(job).accept(requests, {
      ownerTexts: ownerProofTexts(job.topic, job.sourceSnapshot),
      evidenceItems: [
        ...evidenceItemTexts(evidence.bundle),
        ...sharedSourceTexts(job.sourceSnapshot),
      ],
      privateTexts: sharedAttachmentTexts(job.sourceSnapshot),
    });
  }

  /**
   * A failed review reopens research for its evidence-gap blockers (ADR-193) and for the research the reviewer asked
   * for (ADR-244), at most `REVIEW_RESEARCH_PASSES_MAX` times an attempt, on the job's one bundle.
   */
  private async reopenResearch(
    context: GenerationRoundContext,
    round: number,
    outcome: { blockers: string[]; researchRequests?: string[] },
  ): Promise<{ context: GenerationRoundContext; briefNote: string }> {
    const unchanged = { context, briefNote: '' };
    if (!this.workspaceOf(context.job).mayRun('review', Date.now())) return unchanged;
    const gaps = splitBlockers(outcome.blockers).evidenceGaps;
    const subject = this.researchSubjects.get(context.job) ?? context.job.topic;
    const queries = [
      ...this.acceptRequests(context, outcome.researchRequests ?? []),
      ...(gaps.length > 0 ? buildEvidenceGapQueries(subject, gaps) : []),
    ];
    return queries.length === 0 ? unchanged : this.researchMore(context, round, queries, 'review');
  }

  /**
   * The authors' own research requests (ADR-244): one pass an attempt, then the same authors write again on the
   * enlarged bundle. With nothing accepted or nothing new, their first drafts stand.
   */
  private async answerAuthorRequests(
    context: GenerationRoundContext,
    round: number,
    revisionBrief: string,
    drafts: AuthorDraft[],
  ): Promise<{ context: GenerationRoundContext; drafts: AuthorDraft[] }> {
    const workspace = this.workspaceOf(context.job);
    const requests = workspace.takeAuthorRequests();
    const unchanged = { context, drafts };
    if (!workspace.mayRun('author', Date.now())) return unchanged;
    const queries = this.acceptRequests(context, requests);
    if (queries.length === 0) return unchanged;
    const filled = await this.researchMore(context, round, queries, 'author');
    if (filled.context === context) return unchanged;
    const redrafted = await this.redraft(filled.context, round, revisionBrief + filled.briefNote);
    workspace.takeAuthorRequests();
    return { context: filled.context, drafts: redrafted ?? drafts };
  }

  /**
   * The second writing on the enlarged bundle, or null when it failed: a pass a model asked for never fails a job that
   * already has valid drafts (their ids are kept in the larger bundle). The failed calls are already recorded. A
   * cancel, a lost lease and the attempt's time limit still end the job.
   */
  private async redraft(
    context: GenerationRoundContext,
    round: number,
    revisionBrief: string,
  ): Promise<AuthorDraft[] | null> {
    try {
      return await this.runAuthorStage(context, round, revisionBrief);
    } catch (error: unknown) {
      if (
        error instanceof ThreadGenerationCancelledError ||
        error instanceof ThreadGenerationLeaseLostError ||
        error instanceof GenerationAttemptTimeoutError
      ) {
        throw error;
      }
      await this.throwIfCancelled(context.job);
      return null;
    }
  }

  /**
   * One extra research pass into the job's shared bundle. It never fails the job: a pass that is skipped, fails or
   * finds nothing new is a SKIPPED step and the job goes on with the bundle it had, and a failed or empty pass ends
   * further passes. A pass that finds new sources merges only the new items, keeps every existing id, saves the
   * larger bundle and gives the authors the new ids.
   */
  private async researchMore(
    context: GenerationRoundContext,
    round: number,
    queries: readonly string[],
    kind: ResearchPassKind,
  ): Promise<{ context: GenerationRoundContext; briefNote: string }> {
    const { job, evidence } = context;
    const workspace = this.workspaceOf(job);
    const base = { stage: ThreadGenerationStage.RESEARCH, round, roleKind: 'RESEARCH' as const };
    const unchanged = { context, briefNote: '' };
    const skip = (code: string): Promise<void> =>
      this.recorder.record(job.jobId, { ...base, outcome: 'SKIPPED', code });
    if (await this.overResearchBudget(job)) {
      await skip(EVIDENCE_GAP_SPEND_CODE);
      return unchanged;
    }
    workspace.startPass(kind);
    this.chargeHealingAttempt(job);
    await this.throwIfCancelled(job);
    await this.recorder.record(job.jobId, {
      ...base,
      outcome: 'STARTED',
      code: EVIDENCE_GAP_RESEARCH_CODE,
    });
    const startedAt = Date.now();
    let found: ResearchEvidence;
    try {
      found = await this.collectResearch(job, queries, { ...base, checkBudget: true });
    } catch {
      await this.throwIfCancelled(job);
      workspace.close();
      await skip(EVIDENCE_GAP_FAILED_CODE);
      return unchanged;
    }
    const merged = mergeEvidenceBundles(evidence.bundle, found.bundle);
    if (merged.addedIds.length === 0) {
      workspace.close();
      await skip(EVIDENCE_GAP_EMPTY_CODE);
      return unchanged;
    }
    const saved = await this.jobs.saveMergedEvidence(job.jobId, job.attempt, merged);
    if (!saved) throw new ThreadGenerationLeaseLostError();
    await this.recorder.record(job.jobId, {
      ...base,
      outcome: 'SUCCEEDED',
      code: EVIDENCE_GAP_FOUND_CODE,
      durationMs: Date.now() - startedAt,
      rawExcerpt: JSON.stringify({ added: merged.addedIds.length }),
    });
    const enlarged: ResearchEvidence = {
      ...evidence,
      bundle: merged.bundle,
      sha256: merged.sha256,
    };
    return {
      context: this.roundContext(job, enlarged, this.evidenceItems(merged.bundle)),
      briefNote: `\n${EVIDENCE_GAP_BRIEF_NOTE}${merged.addedIds.join(', ')}`,
    };
  }

  /**
   * Runs the queries of one research pass (at most four at a time), logs each query's result
   * count, and combines what came back into one bundle, primary sources first (ADR-195). A query
   * that fails or is skipped for the spend ceiling loses only itself; the pass fails, with the
   * first error, only when no query returned a bundle.
   */
  private async collectResearch(
    job: GenerationPipelineInput,
    queries: readonly string[],
    base: ResearchPassBase,
  ): Promise<ResearchEvidence> {
    const { checkBudget, reserveFollowUpRoom, ...stepBase } = base;
    let started = 0;
    const sendable = this.sendableQueries(job, queries);
    this.workspaceOf(job).noteSearched(sendable);
    const results = await runResearchQueries(sendable, {
      run: (intent) =>
        this.research.run(
          job.ownerId,
          intent,
          job.correlationId,
          this.researchLocales.get(job)?.get(intent.toLowerCase()),
        ),
      // The first pass always sends its first query; later queries stop at the spend ceiling.
      overBudget: async () => {
        started += 1;
        return (checkBudget === true || started > 1) && (await this.overResearchBudget(job));
      },
      throwIfCancelled: () => this.throwIfCancelled(job),
      record: (result, failed) =>
        this.recorder.record(job.jobId, researchQueryStep(result, failed, stepBase)),
    });
    this.noteSourceRuns(
      job,
      results.flatMap(({ evidence }) => (evidence ? [evidence] : [])),
    );
    const combined = combineQueryResults(results, {
      reserveFollowUpRoom: reserveFollowUpRoom === true,
    });
    if (combined) return combined;
    throw (
      results.find(({ error }) => error !== undefined)?.error ??
      new ServiceUnavailableException('Research was skipped at the spend ceiling')
    );
  }

  /**
   * The one gate every research query passes: research-service opens the links in a query, so only the owner's own
   * links may be in one, whoever wrote it (planner, reviewer blocker or a model's request). With nothing left to
   * send, the topic's own queries are sent.
   */
  private sendableQueries(job: GenerationPipelineInput, queries: readonly string[]): string[] {
    const proof = ownerProofTexts(job.topic, job.sourceSnapshot);
    const clean = queries
      .map((query) => scrubResearchQuery(query, proof))
      .filter((query) => query.length > 0);
    return clean.length > 0 ? clean : buildResearchQueries(job.topic);
  }

  /** Spends one healing attempt on the research pass, so it is counted in the attempt's budget. */
  private chargeHealingAttempt(job: GenerationPipelineInput): void {
    if (job.healingBudget) job.healingBudget.jobAttemptsLeft -= 1;
  }

  /** True when the pass would start past the spend ceiling or with no healing attempt left. */
  private async overResearchBudget(job: GenerationPipelineInput): Promise<boolean> {
    if ((job.healingBudget?.jobAttemptsLeft ?? 1) <= 0) return true;
    let spent = job.spentMicroUsd ?? 0;
    try {
      spent = (await this.jobs.readSpentMicroUsd(job.jobId)) ?? spent;
    } catch {
      // The figure the attempt began with still bounds it.
    }
    return isOverSpendCeiling(job.spendCapMicroUsd ?? null, spent);
  }

  private async resolveEvidence(job: GenerationPipelineInput): Promise<ResearchEvidence> {
    const saved = await this.jobs.loadResumeState(job.jobId);
    const savedBundle = checkpointBundleSchema.safeParse(saved.evidenceBundle);
    if (
      saved.evidenceBundle !== null &&
      saved.evidenceBundle !== undefined &&
      !this.isCheckpointIntact(savedBundle, saved.evidenceBundleHash)
    ) {
      throw new ServiceUnavailableException(
        'Saved research checkpoint failed integrity validation',
      );
    }
    if (savedBundle.success && saved.evidenceBundleHash) {
      await this.recordResumed(job.jobId);
      return {
        researchRunId: '',
        bundle: savedBundle.data,
        sha256: saved.evidenceBundleHash,
        version: 1 as const,
      };
    }
    const evidence = await this.runResearch(job);
    if (!savedBundle.success) {
      const savedEvidence = await this.jobs.saveResearchEvidence(job.jobId, job.attempt, evidence);
      if (!savedEvidence) throw new ThreadGenerationLeaseLostError();
    }
    return evidence;
  }

  private isCheckpointIntact(
    parsed: z.ZodSafeParseResult<Record<string, unknown>>,
    savedHash: string | null | undefined,
  ): boolean {
    return (
      parsed.success &&
      Boolean(savedHash) &&
      (this.hash(JSON.stringify(parsed.data)) === savedHash ||
        this.hash(stableJson(parsed.data)) === savedHash)
    );
  }

  private async runRound(
    context: GenerationRoundContext,
    round: number,
    revisionBrief: string,
  ): Promise<GenerationRoundOutcome> {
    const first = await this.runAuthorStage(context, round, revisionBrief);
    const answered = await this.answerAuthorRequests(context, round, revisionBrief, first);
    const outcome = await this.decideRound(answered.context, round, answered.drafts);
    return outcome.kind === 'passed' || answered.context === context
      ? outcome
      : { ...outcome, context: answered.context };
  }

  /** The round's drafts, voted on and reviewed. */
  private async decideRound(
    context: GenerationRoundContext,
    round: number,
    drafts: AuthorDraft[],
  ): Promise<GenerationRoundOutcome> {
    const { job, evidence } = context;
    const consensus = await this.reachConsensus(context, round, drafts);
    if (consensus.status === 'invalid') {
      throw new DeterministicGenerationError('Author preference votes were invalid');
    }
    if (!drafts.some((draft) => this.statesLimitations(job, draft))) {
      return this.limitationsRetry(job, round);
    }
    const preferredCandidate = drafts[consensus.preferredCandidateIndex];
    if (!preferredCandidate)
      throw new ServiceUnavailableException('The Judge has no candidate to review');
    const candidateContext: AuthorCandidateReviewContext = {
      candidates: drafts,
      agreementPercent: consensus.agreementPercent,
      preferredCandidateIndex: consensus.preferredCandidateIndex,
    };
    const judge = await this.runReviewStage(
      context,
      round,
      JUDGE_STAGE,
      job.judge,
      preferredCandidate,
      candidateContext,
    );
    if (judge.revisionBrief !== null) {
      return this.reviewRetry(judge.revisionBrief, judge.review);
    }
    const candidate = drafts[judge.review.selectedCandidateIndex];
    if (!candidate)
      throw new ServiceUnavailableException('The Judge selected an unknown candidate');
    if (!this.statesLimitations(job, candidate)) return this.limitationsRetry(job, round);
    const quoteRetry = await this.checkQuotes(job, round, candidate);
    if (quoteRetry) return quoteRetry;
    const critic = await this.runReviewStage(context, round, CRITIC_STAGE, job.critic, candidate);
    if (critic.revisionBrief !== null) {
      return this.reviewRetry(critic.revisionBrief, critic.review);
    }
    // Typesetting runs on the reviewed text and never fails the job; the hash is the stored text's.
    const final = job.formatStage ? (await this.formatter.format(job, candidate)).draft : candidate;
    return {
      kind: 'passed',
      result: {
        markdown: final.markdown,
        citations: final.citations,
        draftHash: revisionDraftHash(final),
        evidenceBundle: evidence.bundle,
        evidenceHash: evidence.sha256,
        rounds: round,
        authorDrafts: drafts,
        judgeReview: judge.review,
        criticReview: critic.review,
        authorConsensus: consensus.status === 'consensus',
        authorAgreementPercent: consensus.agreementPercent,
        reviewReady: true,
        reviewReasons: [],
        ...(this.acceptedGaps(job).length > 0 ? { gapsDisclosed: true } : {}),
      },
    };
  }

  private noteSourceRuns(job: GenerationPipelineInput, found: readonly ResearchEvidence[]): void {
    const runs = this.sourceRuns.get(job) ?? new Map<string, string>();
    for (const { researchRunId, bundle } of found) {
      const items = Array.isArray(bundle['items']) ? (bundle['items'] as unknown[]) : [];
      for (const item of items) {
        const url = (item as { url?: unknown } | null)?.url;
        if (typeof url === 'string' && researchRunId !== '' && !runs.has(url)) {
          runs.set(url, researchRunId);
        }
      }
    }
    this.sourceRuns.set(job, runs);
  }

  /**
   * The quoted passages of the chosen draft, checked against the sources they cite (ADR-243). A quote no source holds
   * sends the round back before the Critic is paid; on the last round the draft goes on and the owner is told, because
   * a translated quote must not cost the whole job. Anything that cannot be checked (a resumed checkpoint, an older
   * research-service, an outage) changes nothing.
   */
  private async checkQuotes(
    job: GenerationPipelineInput,
    round: number,
    draft: AuthorDraft,
  ): Promise<GenerationRoundOutcome | null> {
    const quoted = quotedCitationsOf(draft.markdown, draft.citations);
    if (quoted.length === 0) return null;
    const missing = unverifiedQuotes(quoted, await this.quoteChecks(job, quoted));
    if (missing.length === 0) return null;
    const reported = missing.slice(0, CITATION_QUOTE_REPORTED_MAX);
    const last = round >= MAX_GENERATION_ROUNDS;
    await this.recorder.record(job.jobId, {
      stage: ThreadGenerationStage.AUTHOR_DRAFTS,
      round,
      outcome: last ? 'SKIPPED' : 'RETRY',
      roleKind: 'SYSTEM',
      code: last ? CITATION_QUOTE_UNVERIFIED_CODE : CITATION_QUOTE_NOT_FOUND_CODE,
      rawExcerpt: reported.join(' | '),
    });
    if (last) return null;
    return {
      kind: 'retry',
      revisionBrief: JSON.stringify({
        revisionBrief: CITATION_QUOTE_BRIEF,
        blockers: [],
        findings: reported,
      }),
      blockers: [],
    };
  }

  /** One check per research run, asked for the job's owner; a run that cannot answer adds nothing. */
  private async quoteChecks(
    job: GenerationPipelineInput,
    quoted: readonly QuotedCitation[],
  ): Promise<QuoteCheck[]> {
    const runs = this.sourceRuns.get(job);
    const byRun = new Map<string, Array<{ url: string; quote: string }>>();
    for (const { quote, urls } of quoted) {
      for (const url of urls) {
        const runId = runs?.get(url);
        if (runId) byRun.set(runId, [...(byRun.get(runId) ?? []), { url, quote }]);
      }
    }
    const checks: QuoteCheck[] = [];
    for (const [runId, asked] of byRun) {
      const batch = asked.slice(0, CITATION_VERIFY_MAX_PER_REQUEST);
      const answers = await this.research
        .verifyCitations(job.ownerId, runId, batch, job.correlationId)
        .catch(() => null);
      for (const [index, { quote, url }] of batch.entries()) {
        const status = answers?.at(index)?.status;
        if (status !== undefined) checks.push({ quote, url, status });
      }
    }
    return checks;
  }

  private reviewRetry(revisionBrief: string, review: StructuredReview): GenerationRoundOutcome {
    return {
      kind: 'retry',
      revisionBrief,
      blockers: review.blockers,
      ...(review.researchRequests ? { researchRequests: review.researchRequests } : {}),
    };
  }

  /** The accepted gaps as a quoted data block at the end of a user prompt; empty when none (ADR-195). */
  private gapsData(job: GenerationPipelineInput): string {
    const block = acceptedGapsDataBlock(this.acceptedGaps(job));
    return block === '' ? '' : `\n${block}`;
  }

  private acceptedGaps(job: GenerationPipelineInput): string[] {
    return normalizeAcceptedGaps(job.acceptedEvidenceGaps);
  }

  /** The owner-visible record that the owner chose to accept these gaps (ADR-194). */
  private async recordAcceptedGaps(job: GenerationPipelineInput): Promise<void> {
    const accepted = this.acceptedGaps(job);
    if (accepted.length === 0) return;
    await this.recorder.record(job.jobId, {
      stage: ThreadGenerationStage.RESEARCH,
      outcome: 'SUCCEEDED',
      roleKind: 'SYSTEM',
      code: ACCEPTED_GAPS_CODE,
      rawExcerpt: accepted.join(' | '),
      excerptMaxChars: ACCEPTED_GAPS_EXCERPT_MAX_CHARS,
    });
  }

  /**
   * Drops the blockers the owner accepted from a review (ADR-194). Anything else stays: a blocker
   * the classifier does not read as an evidence gap, or about another topic, still blocks. The
   * score is never touched.
   */
  private async withoutAcceptedBlockers(
    job: GenerationPipelineInput,
    round: number,
    spec: ReviewStageSpec,
    review: StructuredReview,
  ): Promise<StructuredReview> {
    const accepted = this.acceptedGaps(job);
    if (accepted.length === 0) return review;
    const { waived, remaining } = splitAcceptedBlockers(review.blockers, accepted);
    if (waived.length === 0) return review;
    await this.recorder.record(job.jobId, {
      stage: spec.stage,
      round,
      outcome: 'SUCCEEDED',
      roleKind: 'SYSTEM',
      code: ACCEPTED_GAP_WAIVED_CODE,
      rawExcerpt: waived.join(' | '),
      excerptMaxChars: ACCEPTED_GAPS_EXCERPT_MAX_CHARS,
    });
    return { ...review, blockers: remaining };
  }

  /** True when no gap was accepted, or the draft has the limitations section covering all of them. */
  private statesLimitations(job: GenerationPipelineInput, draft: AuthorDraft): boolean {
    return hasLimitationsSection(draft.markdown, this.acceptedGaps(job), job.contentLocale);
  }

  /** A round fails with a coded step; the next round's authors are asked to add the section. */
  private async limitationsRetry(
    job: GenerationPipelineInput,
    round: number,
  ): Promise<GenerationRoundOutcome> {
    await this.recorder.record(job.jobId, {
      stage: ThreadGenerationStage.AUTHOR_DRAFTS,
      round,
      outcome: 'RETRY',
      roleKind: 'SYSTEM',
      code: LIMITATIONS_MISSING_CODE,
    });
    return {
      kind: 'retry',
      revisionBrief: JSON.stringify({
        revisionBrief: LIMITATIONS_MISSING_BRIEF,
        blockers: [],
        findings: this.acceptedGaps(job).map(sanitizeGapForPrompt),
      }),
      blockers: [],
    };
  }

  private async runAuthorStage(
    context: GenerationRoundContext,
    round: number,
    revisionBrief: string,
  ): Promise<AuthorDraft[]> {
    const { job, evidence, evidenceItems, sharedMaterial } = context;
    await this.enterStage(job, ThreadGenerationStage.AUTHOR_DRAFTS, round);
    const authorResults = await this.callAuthors(
      job,
      round,
      sharedMaterial,
      evidence.sha256,
      revisionBrief,
      evidenceItems,
    );
    const drafts = this.requireFulfilled(authorResults, 'An author role failed');
    await this.checkCitations(job, round, drafts, evidenceItems);
    return drafts;
  }

  private async reachConsensus(
    context: GenerationRoundContext,
    round: number,
    candidates: AuthorDraft[],
  ): Promise<AuthorConsensusResult> {
    const { job, evidence } = context;
    const voteMaterial = buildSharedMaterial(job, evidence.bundle);
    await this.enterStage(job, ThreadGenerationStage.CONSENSUS, round);
    const voteResults = await Promise.allSettled(
      job.authors.map((role) =>
        this.callCandidateVote(job, role, candidates, voteMaterial, evidence.sha256, round),
      ),
    );
    const votes = this.requireFulfilled(voteResults, 'An author role failed to vote');
    const consensus = resolveAuthorConsensus(
      votes.map((vote) => ({
        role: vote.roleId,
        preferredCandidateIndex: vote.preferredCandidateIndex,
      })),
      candidates.length,
    );
    if (consensus.status === 'invalid') return consensus;
    await this.recorder.record(job.jobId, {
      stage: ThreadGenerationStage.CONSENSUS,
      round,
      outcome: 'SUCCEEDED',
      roleKind: 'SYSTEM',
      rawExcerpt: `Author preference agreement: ${String(consensus.agreementPercent)}%.`,
    });
    return consensus;
  }

  private async runReviewStage(
    context: GenerationRoundContext,
    round: number,
    spec: ReviewStageSpec,
    role: ModelRole,
    draft: AuthorDraft,
    candidateContext?: AuthorCandidateReviewContext,
  ): Promise<ReviewStageResult> {
    const { job, evidence, sharedMaterial } = context;
    await this.enterStage(job, spec.stage, round);
    const review = await this.withoutAcceptedBlockers(
      job,
      round,
      spec,
      await this.callReview(
        job,
        role,
        spec.reviewer,
        round,
        sharedMaterial,
        draft,
        evidence.sha256,
        candidateContext,
      ),
    );
    if (review.score >= spec.minScore && review.blockers.length === 0) {
      return { review, revisionBrief: null };
    }
    const revisionBrief = this.reviewBrief(review);
    await this.recordReviewRetry(job, round, spec, review);
    return { review, revisionBrief };
  }

  async reviewRevision(
    input: GenerationPipelineInput,
    draft: AuthorDraft,
    evidenceBundle: Record<string, unknown>,
    evidenceHash: string,
  ): Promise<GenerationPipelineResult> {
    const checked = { ...this.validateRoles(input), healingBudget: createHealingBudget(input) };
    await this.noteSkippedFallbacks(input, checked);
    return this.withAttemptCeiling(checked, (job) =>
      this.runRevisionReview(job, draft, evidenceBundle, evidenceHash),
    );
  }

  private async runRevisionReview(
    unread: GenerationPipelineInput,
    draft: AuthorDraft,
    evidenceBundle: Record<string, unknown>,
    evidenceHash: string,
  ): Promise<GenerationPipelineResult> {
    const job = await this.topicReader.read(unread);
    const evidenceItems = this.evidenceItems(evidenceBundle);
    await this.checkCitations(job, 1, [draft], evidenceItems);
    const draftHash = revisionDraftHash(draft);
    const sharedMaterial = buildSharedMaterial(job, evidenceBundle, {
      exactCandidateHash: draftHash,
    });
    const authorVotes = await Promise.allSettled(
      job.authors.map((role) =>
        this.callRevisionVote(job, role, draft, draftHash, sharedMaterial, evidenceHash),
      ),
    );
    const votes = this.requireFulfilled(authorVotes, 'An author role failed to review the edit');
    await this.throwIfCancelled(job);
    const judge = await this.callReview(
      job,
      job.judge,
      ReviewerRole.JUDGE,
      1,
      sharedMaterial,
      draft,
      evidenceHash,
    );
    const critic = await this.callReview(
      job,
      job.critic,
      ReviewerRole.CRITIC,
      1,
      sharedMaterial,
      draft,
      evidenceHash,
    );
    const evaluation = evaluateRevisionReview({
      draft,
      expectedAuthorIds: job.authors.map(({ id }) => id),
      votes,
      judge,
      critic,
      evidence: evidenceItems,
    });
    return {
      markdown: draft.markdown,
      citations: draft.citations,
      draftHash: evaluation.draftHash,
      evidenceBundle,
      evidenceHash,
      rounds: 1,
      authorDrafts: [],
      judgeReview: judge,
      criticReview: critic,
      authorConsensus: evaluation.authorAgreementPercent > 50,
      authorAgreementPercent: evaluation.authorAgreementPercent,
      reviewReady: evaluation.ready,
      reviewReasons: evaluation.reasons,
    };
  }

  /** Tells the owner a saved checkpoint was reused instead of paying for the work again. */
  private async recordResumed(jobId: string, roleId?: string): Promise<void> {
    const info = roleId ? roleStepInfo(roleId) : undefined;
    await this.recorder.record(jobId, {
      stage: info?.stage ?? ThreadGenerationStage.RESEARCH,
      outcome: 'SKIPPED',
      roleKind: info?.roleKind ?? 'SYSTEM',
      roleId: roleId ?? null,
      code: STEP_RESUMED_CODE,
    });
  }

  /**
   * What the first research pass searches for. With the planning stage on, the planner names the
   * subject from the topic box and the conversation together; without an answer, the box's queries
   * and the conversation's are both used. The box alone is searched only when planning is off.
   */
  private async firstResearchQueries(job: GenerationPipelineInput): Promise<string[]> {
    if (job.briefStage !== true) return buildResearchQueries(job.topic);
    const brief = await this.briefPlanner.plan(job);
    if (brief === null) {
      return buildFallbackResearchQueries(job.topic, conversationSeed(job.sourceSnapshot));
    }
    this.researchSubjects.set(job, brief.subject);
    this.researchLocales.set(job, localQueryLocales(brief));
    return buildBriefResearchQueries(job.topic, brief);
  }

  private async runResearch(job: GenerationPipelineInput): Promise<ResearchEvidence> {
    const base = { stage: ThreadGenerationStage.RESEARCH, roleKind: 'RESEARCH' as const };
    const queries = await this.firstResearchQueries(job);
    for (let attempt = 1; ; attempt += 1) {
      const startedAt = Date.now();
      await this.recorder.record(job.jobId, { ...base, outcome: 'STARTED' });
      try {
        const evidence = await this.collectResearch(job, queries, {
          ...base,
          reserveFollowUpRoom: true,
        });
        await this.recorder.record(job.jobId, {
          ...base,
          outcome: 'SUCCEEDED',
          durationMs: Date.now() - startedAt,
        });
        return evidence;
      } catch (error: unknown) {
        const parsed = parseStepError(error, 'RESEARCH_FAILED');
        await this.recorder.record(job.jobId, {
          ...base,
          outcome: 'FAILED',
          code: parsed.code,
          httpStatus: parsed.httpStatus,
          durationMs: Date.now() - startedAt,
        });
        // Research is a service call, not a model: a short wait is the whole remedy (ADR-181).
        if (attempt >= RESEARCH_ATTEMPTS || job.signal?.aborted === true) throw error;
        await this.recorder.record(job.jobId, {
          ...base,
          outcome: 'RETRY',
          code: ThreadHealingStrategy.BACKOFF_RETRY,
          rawExcerpt: ThreadFailureClass.RESEARCH_FAILED,
        });
        await waitBeforeRetry(backoffDelayMs(attempt - 1, null) ?? 0, job.signal);
        await this.throwIfCancelled(job);
      }
    }
  }

  private async enterStage(
    job: GenerationPipelineInput,
    stage: ThreadGenerationStage,
    round: number,
  ): Promise<void> {
    await this.jobs.saveProgress(job.jobId, job.attempt, stage, round);
    await this.recorder.record(job.jobId, {
      stage,
      round,
      outcome: 'STARTED',
      roleKind: 'SYSTEM',
    });
  }

  private async checkCitations(
    job: GenerationPipelineInput,
    round: number,
    drafts: AuthorDraft[],
    evidence: Map<string, string>,
  ): Promise<void> {
    try {
      this.validateCitations(drafts, evidence);
    } catch (error: unknown) {
      await this.recorder.record(job.jobId, {
        stage: ThreadGenerationStage.AUTHOR_DRAFTS,
        round,
        outcome: 'FAILED',
        roleKind: 'SYSTEM',
        code: parseStepError(error).code,
      });
      throw error;
    }
  }

  /**
   * The owner-visible record of a review that did not pass: the score, the minimum and the
   * blockers. A score that met the minimum failed on its blockers alone and says so with its own
   * code, so the panel never calls it "too low".
   */
  private async recordReviewRetry(
    job: GenerationPipelineInput,
    round: number,
    spec: ReviewStageSpec,
    review: StructuredReview,
  ): Promise<void> {
    const isJudge = spec.reviewer === ReviewerRole.JUDGE;
    const kind = isJudge ? 'JUDGE' : 'CRITIC';
    const code = review.score >= spec.minScore ? blockedReviewCode(kind) : `${kind}_SCORE_LOW`;
    const role = isJudge ? job.judge : job.critic;
    const answered = this.reviewerModels.get(job)?.get(role.id);
    await this.recorder.record(job.jobId, {
      stage: kind,
      round,
      outcome: 'RETRY',
      roleKind: kind,
      roleId: role.id,
      ...(answered ? { provider: answered.provider, model: answered.model } : {}),
      code,
      rawExcerpt: serializeVerdict(
        review,
        spec.minScore,
        answered
          ? { ...answered, fallback: candidateKey(answered) !== candidateKey(role) }
          : undefined,
      ),
      excerptMaxChars: VERDICT_EXCERPT_MAX_CHARS,
    });
  }

  private callAuthors(
    job: GenerationPipelineInput,
    round: number,
    sharedMaterial: string,
    evidenceHash: string,
    revisionBrief: string,
    evidenceItems: Map<string, string>,
  ): Promise<PromiseSettledResult<AuthorDraft>[]> {
    return Promise.allSettled(
      job.authors.map((role) =>
        this.callAuthor(
          job,
          role,
          round,
          sharedMaterial,
          evidenceHash,
          revisionBrief,
          evidenceItems,
        ),
      ),
    );
  }

  private validateRoles(input: GenerationPipelineInput): GenerationPipelineInput {
    if (input.authors.length < 3 || input.authors.length > 5) {
      throw new DeterministicGenerationError('Generation requires three to five author roles');
    }
    const roles = [...input.authors, input.judge, input.critic].map((role) => {
      const parsed = modelRoleSchema.safeParse(role);
      if (!parsed.success) {
        throw new DeterministicGenerationError('A model role configuration is invalid');
      }
      // A fallback that is the primary itself cannot help; skip it (noted as a step), do not fail.
      // A different model of the same provider is a real fallback (ADR-181).
      return {
        ...parsed.data,
        fallbacks: parsed.data.fallbacks.filter(
          (fallback) =>
            fallback.provider !== parsed.data.provider || fallback.model !== parsed.data.model,
        ),
      };
    });
    const authors = roles.slice(0, input.authors.length);
    const judge = roles[input.authors.length];
    const critic = roles[input.authors.length + 1];
    if (!judge || !critic)
      throw new DeterministicGenerationError('Judge and Critic roles are required');
    const roleIds = roles.map((role) => role.id);
    if (new Set(roleIds).size !== roleIds.length) {
      throw new ServiceUnavailableException('Generation role identifiers must be unique');
    }
    return { ...input, authors, judge, critic };
  }

  /** One SKIPPED step per role whose same-provider fallback was dropped, so the owner sees why. */
  private async noteSkippedFallbacks(
    original: GenerationPipelineInput,
    checked: GenerationPipelineInput,
  ): Promise<void> {
    const before = new Map(
      [...original.authors, original.judge, original.critic].map((role) => [role.id, role]),
    );
    for (const role of [...checked.authors, checked.judge, checked.critic]) {
      if ((before.get(role.id)?.fallbacks.length ?? 0) === role.fallbacks.length) continue;
      const info = roleStepInfo(role.id);
      await this.recorder.record(original.jobId, {
        stage: info.stage,
        outcome: 'SKIPPED',
        roleKind: info.roleKind,
        roleId: role.id,
        provider: role.provider,
        model: role.model,
        code: STEP_FALLBACK_SKIPPED_CODE,
      });
    }
  }

  private async callAuthor(
    input: GenerationPipelineInput,
    role: ModelRole,
    round: number,
    sharedMaterial: string,
    evidenceHash: string,
    revisionBrief: string,
    evidenceItems: Map<string, string>,
  ): Promise<AuthorDraft> {
    const prompts: RolePrompt = {
      systemPrompt: buildAuthorSystemPrompt(
        input.contentLocale,
        input.articleLength,
        input.acceptedEvidenceGaps,
      ),
      userPrompt: `${sharedMaterial}\nRevision brief: ${revisionBrief || 'Create a complete first draft.'}${citationTable(evidenceItems)}${this.gapsData(input)}`,
      sharedMaterial,
    };
    const saved = await this.jobs.findCommunication(
      input.jobId,
      role.id,
      round,
      evidenceHash,
      this.hash(`${prompts.systemPrompt}\n${prompts.userPrompt}`),
    );
    if (saved !== null) {
      await this.recordResumed(input.jobId, role.id);
      const parsed = authorDraftSchema.safeParse(saved);
      if (!parsed.success) throw new ServiceUnavailableException('A saved author draft is invalid');
      return parsed.data;
    }
    // Accepted citation shapes are normalised first, then the evidence rule is enforced.
    const outputSchema = z.preprocess(
      (value) => normalizeAuthorOutput(value, evidenceItems),
      authorDraftSchema.refine((draft) =>
        draft.citations.every(({ evidenceId, url }) => evidenceItems.get(evidenceId) === url),
      ),
    );
    const response = await this.callRole(
      input,
      role,
      `author-${role.id}`,
      round,
      prompts,
      // A draft citing anything outside the evidence bundle is a wrong answer, so retry it.
      outputSchema,
      AUTHOR_REPLY_SHAPE,
    );
    const reply = this.parseJson(response.content, outputSchema);
    const parsed = outputSchema.safeParse(reply);
    if (!parsed.success)
      throw new ServiceUnavailableException('An author returned an invalid draft');
    this.workspaceOf(input).collectAuthorRequests(readResearchRequests(reply));
    await this.persistCommunication(
      input,
      role,
      round,
      evidenceHash,
      prompts,
      response,
      parsed.data,
    );
    return parsed.data;
  }

  private async callReview(
    input: GenerationPipelineInput,
    role: ModelRole,
    reviewer: ReviewerRole,
    round: number,
    sharedMaterial: string,
    draft: AuthorDraft,
    evidenceHash: string,
    candidateContext?: AuthorCandidateReviewContext,
  ): Promise<StructuredReview> {
    const candidateCount = candidateContext?.candidates.length ?? 1;
    const accepts = reviewSchemaForCandidateCount(
      candidateCount,
      candidateContext?.preferredCandidateIndex ?? 0,
    );
    const prompts: RolePrompt = {
      systemPrompt: buildReviewSystemPrompt(
        reviewer,
        input.contentLocale,
        candidateCount,
        input.acceptedEvidenceGaps,
      ),
      userPrompt: `${
        candidateContext
          ? `${sharedMaterial}\nAuthor preference agreement: ${String(candidateContext.agreementPercent)}%.\nCandidates in author order:\n${JSON.stringify(candidateContext.candidates)}`
          : `${sharedMaterial}\nDraft:\n${JSON.stringify(draft)}`
      }${this.gapsData(input)}`,
      sharedMaterial,
    };
    const saved = await this.jobs.findCommunication(
      input.jobId,
      role.id,
      round,
      evidenceHash,
      this.hash(`${prompts.systemPrompt}\n${prompts.userPrompt}`),
    );
    if (saved !== null) {
      await this.recordResumed(input.jobId, role.id);
      await this.noteSavedReviewer(input, role);
      const parsed = accepts.safeParse(saved);
      if (!parsed.success)
        throw new ServiceUnavailableException(`${reviewer} has a saved invalid review`);
      return parsed.data;
    }
    const response = await this.callRole(
      input,
      role,
      reviewer.toLowerCase(),
      round,
      prompts,
      accepts,
      REVIEW_REPLY_SHAPE,
    );
    this.noteReviewer(input, role.id, { provider: response.provider, model: response.model });
    const reply = this.parseJson(response.content, accepts);
    const parsed = accepts.safeParse(reply);
    if (!parsed.success)
      throw new ServiceUnavailableException(`${reviewer} returned an invalid review`);
    const requests = readResearchRequests(reply);
    await this.persistCommunication(
      input,
      role,
      round,
      evidenceHash,
      prompts,
      response,
      parsed.data,
    );
    return requests.length > 0 ? { ...parsed.data, researchRequests: requests } : parsed.data;
  }

  private noteReviewer(
    input: GenerationPipelineInput,
    roleId: string,
    model: { provider: string; model: string },
  ): void {
    const known =
      this.reviewerModels.get(input) ?? new Map<string, { provider: string; model: string }>();
    known.set(roleId, model);
    this.reviewerModels.set(input, known);
  }

  /** A review replayed from a saved reply was answered by the model the saved reply names. */
  private async noteSavedReviewer(input: GenerationPipelineInput, role: ModelRole): Promise<void> {
    const key = await this.loadSuccessful(input.jobId, role.id);
    const slash = key?.indexOf('/') ?? -1;
    if (key && slash > 0) {
      this.noteReviewer(input, role.id, {
        provider: key.slice(0, slash),
        model: key.slice(slash + 1),
      });
    }
  }

  private async callRevisionVote(
    input: GenerationPipelineInput,
    role: ModelRole,
    draft: AuthorDraft,
    draftHash: string,
    sharedMaterial: string,
    evidenceHash: string,
    { communicationPrefix, round }: { communicationPrefix: string; round: number } = {
      communicationPrefix: 'revision-author',
      round: 1,
    },
  ): Promise<RevisionAuthorVote> {
    const communicationRole = { ...role, id: `${communicationPrefix}-${role.id}` };
    const prompts: RolePrompt = {
      sharedMaterial,
      systemPrompt:
        'Review the exact candidate draft for factual support, coherence, and safety. Do not rewrite it. Return JSON {"agrees": boolean} only; do not repeat the hash. Do not include chain-of-thought.',
      userPrompt: `${sharedMaterial}\nExact candidate hash: ${draftHash}\nDraft:\n${JSON.stringify(draft)}`,
    };
    const saved = await this.jobs.findCommunication(
      input.jobId,
      communicationRole.id,
      round,
      evidenceHash,
      this.hash(`${prompts.systemPrompt}\n${prompts.userPrompt}`),
    );
    if (saved !== null) await this.recordResumed(input.jobId, communicationRole.id);
    const response =
      saved === null
        ? await this.callRole(
            input,
            role,
            communicationRole.id,
            round,
            prompts,
            revisionAuthorResponseSchema,
            VOTE_REPLY_SHAPE,
          )
        : null;
    const parsed = revisionAuthorResponseSchema.safeParse(
      saved ?? this.parseJson(response?.content ?? '', revisionAuthorResponseSchema),
    );
    if (!parsed.success) {
      throw new ServiceUnavailableException('An author returned an invalid edit review');
    }
    if (saved === null) {
      if (!response) throw new ServiceUnavailableException('An author response is missing');
      const persisted = await this.jobs.saveCommunication({
        jobId: input.jobId,
        attempt: input.attempt,
        role: communicationRole.id,
        round,
        inputHash: this.hash(`${prompts.systemPrompt}\n${prompts.userPrompt}`),
        evidenceHash,
        response,
        output: parsed.data,
      });
      if (!persisted) throw new ThreadGenerationLeaseLostError();
    }
    // The hash comes from the request, never from the model's echo.
    return { roleId: role.id, agrees: parsed.data.agrees, draftHash };
  }

  private async callCandidateVote(
    input: GenerationPipelineInput,
    role: ModelRole,
    candidates: AuthorDraft[],
    sharedMaterial: string,
    evidenceHash: string,
    round: number,
  ): Promise<RevisionCandidateVote> {
    const communicationRole = { ...role, id: `candidate-vote-${role.id}` };
    const prompts: RolePrompt = {
      sharedMaterial,
      systemPrompt:
        'Compare the candidate drafts for factual support, coherence, completeness, and safety. Choose the strongest candidate. Return only JSON {"preferredCandidateIndex": integer} using the zero-based author order. Do not rewrite the draft or include chain-of-thought.',
      userPrompt: `${sharedMaterial}\nCandidates in author order:\n${JSON.stringify(candidates)}`,
    };
    const inputHash = this.hash(`${prompts.systemPrompt}\n${prompts.userPrompt}`);
    const saved = await this.jobs.findCommunication(
      input.jobId,
      communicationRole.id,
      round,
      evidenceHash,
      inputHash,
    );
    if (saved !== null) await this.recordResumed(input.jobId, communicationRole.id);
    const accepts = revisionCandidateVoteResponseSchema.refine(
      (vote) => vote.preferredCandidateIndex < candidates.length,
    );
    const response =
      saved === null
        ? await this.callRole(
            input,
            role,
            `consensus-author-${role.id}`,
            round,
            prompts,
            accepts,
            AUTHOR_CANDIDATE_VOTE_REPLY_SHAPE,
          )
        : null;
    const parsed = accepts.safeParse(saved ?? this.parseJson(response?.content ?? '', accepts));
    if (!parsed.success) {
      throw new ServiceUnavailableException('An author returned an invalid candidate preference');
    }
    if (saved === null) {
      if (!response) throw new ServiceUnavailableException('An author response is missing');
      const persisted = await this.jobs.saveCommunication({
        jobId: input.jobId,
        attempt: input.attempt,
        role: communicationRole.id,
        round,
        inputHash,
        evidenceHash,
        response,
        output: parsed.data,
      });
      if (!persisted) throw new ThreadGenerationLeaseLostError();
    }
    return { roleId: role.id, preferredCandidateIndex: parsed.data.preferredCandidateIndex };
  }

  private async persistCommunication(
    input: GenerationPipelineInput,
    role: ModelRole,
    round: number,
    evidenceHash: string,
    prompts: RolePrompt,
    response: ChatModelResponse,
    output: Record<string, unknown>,
  ): Promise<void> {
    const saved = await this.jobs.saveCommunication({
      jobId: input.jobId,
      attempt: input.attempt,
      role: role.id,
      round,
      inputHash: this.hash(`${prompts.systemPrompt}\n${prompts.userPrompt}`),
      evidenceHash,
      response,
      output,
    });
    if (!saved) throw new ThreadGenerationLeaseLostError();
  }

  private callRole(
    input: GenerationPipelineInput,
    role: ModelRole,
    roleKey: string,
    round: number,
    prompt: RolePrompt,
    accepts: z.ZodType,
    shapeHint: string,
  ): Promise<ChatModelResponse> {
    const budget = input.healingBudget ?? createHealingBudget(input);
    return this.healer.call(input, budget, { role, roleKey, round, prompt, accepts, shapeHint });
  }

  /** Health of each model in the last hour, read best effort and cached for a minute. */
  private async loadHealth(): Promise<ReadonlyMap<string, CandidateHealth>> {
    const now = Date.now();
    if (this.healthCache && this.healthCache.expiresAt > now) return this.healthCache.value;
    let value: ReadonlyMap<string, CandidateHealth> = new Map();
    try {
      value = await this.recorder.recentModelHealth(new Date(now - HEALTH_WINDOW_MS));
    } catch {
      // Ranking is an optimisation: without it the pool keeps the catalog's order.
    }
    this.healthCache = { value, expiresAt: now + HEALTH_CACHE_TTL_MS };
    return value;
  }

  /** Models that failed this role for their own reasons in an earlier attempt of this job. */
  private async loadDemoted(jobId: string, roleId: string): Promise<ReadonlySet<string>> {
    try {
      return await this.recorder.modelSpecificFailures(jobId, roleId);
    } catch {
      return new Set();
    }
  }

  private async loadSuccessful(jobId: string, roleId: string): Promise<string | null> {
    try {
      const model = await this.jobs.findLastSuccessfulModel(jobId, roleId);
      return model ? `${model.provider}/${model.model}` : null;
    } catch {
      return null;
    }
  }

  private evidenceItems(bundle: Record<string, unknown>): Map<string, string> {
    const items = bundle['items'];
    if (!Array.isArray(items))
      throw new ServiceUnavailableException('Research returned no evidence items');
    const evidence = new Map<string, string>();
    for (const item of items) {
      if (
        typeof item === 'object' &&
        item !== null &&
        'id' in item &&
        typeof item.id === 'string' &&
        'url' in item &&
        typeof item.url === 'string'
      ) {
        evidence.set(item.id, item.url);
      }
    }
    if (evidence.size === 0)
      throw new ServiceUnavailableException('Research returned no citable evidence');
    return evidence;
  }

  private validateCitations(drafts: AuthorDraft[], evidence: Map<string, string>): void {
    for (const draft of drafts) {
      if (draft.citations.some((citation) => evidence.get(citation.evidenceId) !== citation.url)) {
        throw new ServiceUnavailableException('A draft cited a URL outside its evidence bundle');
      }
    }
  }

  private requireFulfilled<T>(results: PromiseSettledResult<T>[], message: string): T[] {
    // An owner/billing refusal (cap too low, credit spent) wins over everything: another attempt is
    // refused the same way and re-runs the authors. Otherwise a transient failure wins, so a retry
    // is not skipped on a hunch.
    const rejections = results.filter((result) => result.status === 'rejected');
    const rejected =
      rejections.find((result) =>
        NON_RETRYABLE_STEP_CODES.has(parseStepError(result.reason, STEP_FALLBACK_ERROR_CODE).code),
      ) ??
      rejections.find((result) => !isDeterministicGenerationError(result.reason)) ??
      rejections[0];
    if (
      rejected?.status === 'rejected' &&
      (rejected.reason instanceof ThreadGenerationCancelledError ||
        rejected.reason instanceof GenerationAttemptTimeoutError)
    ) {
      throw rejected.reason;
    }
    if (rejected?.status === 'rejected') {
      throw new ServiceUnavailableException(message, { cause: rejected.reason });
    }
    return results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
  }

  private reviewBrief(review: {
    revisionBrief: string;
    blockers: string[];
    findings: string[];
  }): string {
    return JSON.stringify({
      revisionBrief: review.revisionBrief,
      blockers: review.blockers,
      findings: review.findings,
    });
  }

  private parseJson(content: string, accepts: z.ZodType): unknown {
    const parsed = parseModelJson(content, accepts);
    if (parsed === undefined) {
      throw new ServiceUnavailableException('A model returned invalid structured output');
    }
    return parsed;
  }

  /** Spend bookkeeping never fails a generation: the model call it describes already happened. */
  private async recordSpend(
    jobId: string,
    budgetId: string,
    microUsd: number | undefined,
  ): Promise<void> {
    if (microUsd) {
      try {
        await this.jobs.addSpend(jobId, microUsd);
      } catch {
        this.logger.warn('Generation spend could not be recorded');
      }
    }
    // After the call settled: the budget row now holds its real cost (throttled, best effort).
    await this.spendSync.sync(jobId, budgetId);
  }

  private hash(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  private async throwIfCancelled(input: GenerationPipelineInput): Promise<void> {
    if (input.signal?.aborted) throw abortReasonToError(input.signal.reason);
    if (await input.isCancellationRequested?.()) throw new ThreadGenerationCancelledError();
  }
}
