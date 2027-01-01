import { HttpStatus, Injectable, Logger } from '@nestjs/common';

import { BusinessException } from '../../../common/errors/business.exception';
import { ConnectorAction } from '../../connector-access/enums/connector-action.enum';
import { ConnectorAccessService } from '../../connector-access/services/connector-access.service';
import { WorkspaceAdapterFactory } from '../../workspace/adapters/workspace-adapter.factory';
import { TokenRefreshManager } from '../../workspace/managers/token-refresh.manager';
import { WorkspaceConnectorRepository } from '../../workspace/repositories/workspace-connector.repository';
import {
  CHAIN_RUN_ABORTED_MESSAGE,
  CHAIN_RUN_HEARTBEAT_MS,
  CHAIN_RUN_RESPONSE_WAIT_MS,
  CHAIN_STEP_INTERRUPTED_MESSAGE,
} from '../constants/chain-cadence.constants';
import { ChainRepository } from '../repositories/chain.repository';
import { classifyChainStepError, describeError } from '../utilities/chain-error-classifier.utility';
import { resolveChainPayload } from '../utilities/chain-placeholder-resolver.utility';
import type { WorkspaceAdapter } from '../../workspace/adapters/workspace-adapter.interface';
import type { WriteActionResult } from '../../workspace/types/workspace.types';
import type { ChainDsl, ChainRunView, ChainStep, ChainStepOutputs } from '../types/chain.types';
import type { InputJsonValue } from '../../../common/types/database-json.types';
import type { WorkspaceProvider } from '../../../generated/prisma';
import type { WorkspaceProvider as ProviderEnum } from '../../../common/enums/workspace-provider.enum';

// v3 round 12 (2026-05-14) — Prompt 11: cross-workspace chain executor.
//
// Runs a chain SEQUENTIALLY (step 1 → 2 → 3). Each step:
//   1. resolves {{steps.*.output.*}} placeholders from earlier steps;
//   2. checks the caller has PROPOSE_AI_ACTION access on the step's
//      connector (chains execute write actions, so reuse the same RBAC
//      gate as the approval queue);
//   3. calls the provider adapter's executeWriteAction;
//   4. records the WriteActionResult so later steps can reference it.
//
// Any step failure (unresolved placeholder, access denied, adapter
// error, adapter returns success=false) fails the step AND the run,
// and execution stops — a chain is all-or-nothing by design.
//
// Execution is not tied to the request: 20 slow steps outlive the browser
// (30 s) and nginx timeouts. run()/resume() wait CHAIN_RUN_RESPONSE_WAIT_MS,
// then answer with the RUNNING view; the run carries on, records every step,
// and is read back through GET :id/runs.
@Injectable()
export class ChainExecutorManager {
  private readonly logger = new Logger(ChainExecutorManager.name);

  constructor(
    private readonly chainRepo: ChainRepository,
    private readonly connectorRepo: WorkspaceConnectorRepository,
    private readonly adapterFactory: WorkspaceAdapterFactory,
    private readonly tokenRefresh: TokenRefreshManager,
    private readonly accessService: ConnectorAccessService,
  ) {}

  async run(userId: string, chainId: string): Promise<ChainRunView> {
    const chain = await this.chainRepo.findById(chainId);
    if (chain?.userId !== userId) {
      throw new BusinessException('workspace.chain.not_found', 'NOT_FOUND', HttpStatus.NOT_FOUND);
    }
    if (!chain.isEnabled) {
      throw new BusinessException(
        'workspace.chain.disabled',
        'CHAIN_DISABLED',
        HttpStatus.BAD_REQUEST,
      );
    }
    const dsl = chain.dsl as unknown as ChainDsl;
    const runRow = await this.chainRepo.createRun({
      chainId,
      userId,
      status: 'RUNNING',
      dslSnapshot: chain.dsl as InputJsonValue,
      startedAt: new Date(),
    });

    return this.respondWithin(runRow.id, this.executeFromIndex(userId, runRow.id, dsl, {}, 0));
  }

  /**
   * Phase 05 (scoped safety-net slice) — resumes a FAILED run from its
   * first non-SUCCEEDED step instead of re-running the whole chain from
   * scratch. Already-SUCCEEDED steps are never re-executed — their stored
   * `output` is reused as-is — which is what makes this safe: retrying a
   * write action that already completed (e.g. re-running CREATE_ISSUE)
   * would create a duplicate external side effect, and none of these
   * provider APIs support a real idempotency key to prevent that. Skipping
   * already-succeeded steps sidesteps the problem entirely rather than
   * papering over it with an unenforced idempotency field.
   *
   * Uses the run's `dslSnapshot`, not the chain's current (possibly since
   * edited) `dsl`, so a resume always continues the exact definition that
   * was actually running — the same reasoning `dslSnapshot` already exists
   * for in `run()`.
   */
  async resume(userId: string, chainId: string, runId: string): Promise<ChainRunView> {
    const chain = await this.chainRepo.findById(chainId);
    if (chain?.userId !== userId) {
      throw new BusinessException('workspace.chain.not_found', 'NOT_FOUND', HttpStatus.NOT_FOUND);
    }
    const run = await this.chainRepo.findRunWithSteps(runId);
    if (run?.chainId !== chainId || run.userId !== userId) {
      throw new BusinessException(
        'workspace.chain.run_not_found',
        'NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    if (run.status !== 'FAILED') {
      throw this.notResumable(run.status);
    }

    const dsl = run.dslSnapshot as unknown as ChainDsl;
    const outputs: ChainStepOutputs = {};
    let resumeIndex = dsl.steps.length;
    for (let i = 0; i < dsl.steps.length; i += 1) {
      const step = dsl.steps.at(i);
      if (step === undefined) continue;
      const priorAttempt = run.steps.find((s) => s.stepId === step.id && s.status === 'SUCCEEDED');
      if (priorAttempt === undefined) {
        resumeIndex = i;
        break;
      }
      Object.assign(outputs, {
        [step.id]: (priorAttempt.output as Record<string, unknown> | null) ?? {},
      });
    }

    // A step cut off mid-write may already have reached the provider: sending it again would do it twice.
    const nextStepId = dsl.steps.at(resumeIndex)?.id;
    const isInDoubt = run.steps.some(
      (s) =>
        s.stepId === nextStepId &&
        (s.status === 'RUNNING' || s.error === CHAIN_STEP_INTERRUPTED_MESSAGE),
    );
    if (isInDoubt) {
      throw this.notResumable('INTERRUPTED');
    }

    // Atomic: of two resumes sent together only one may replay the writes.
    if (!(await this.chainRepo.claimFailedRunForResume(runId))) {
      throw this.notResumable('RUNNING');
    }
    return this.respondWithin(
      runId,
      this.executeFromIndex(userId, runId, dsl, outputs, resumeIndex),
    );
  }

  private notResumable(status: string): BusinessException {
    return new BusinessException(
      'workspace.chain.run_not_resumable',
      'RUN_NOT_RESUMABLE',
      HttpStatus.BAD_REQUEST,
      { status },
    );
  }

  // Waits for the run up to the response budget, then returns whatever state the run has reached.
  private async respondWithin(runId: string, execution: Promise<void>): Promise<ChainRunView> {
    let timer: NodeJS.Timeout | undefined;
    const budget = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, CHAIN_RUN_RESPONSE_WAIT_MS);
    });
    await Promise.race([execution, budget]);
    clearTimeout(timer);
    return this.buildRunView(runId);
  }

  // Never rejects: it may outlive its request, where a rejection would reach nobody.
  private async executeFromIndex(
    userId: string,
    runId: string,
    dsl: ChainDsl,
    outputs: ChainStepOutputs,
    startIndex: number,
  ): Promise<void> {
    const heartbeat = setInterval(() => void this.beat(runId), CHAIN_RUN_HEARTBEAT_MS);
    try {
      let runError: string | null = null;
      for (let i = startIndex; i < dsl.steps.length; i += 1) {
        const step = dsl.steps.at(i);
        if (step === undefined) continue;
        const stepResult = await this.executeStep(userId, runId, step, i, outputs);
        if (!stepResult.ok) {
          runError = stepResult.error;
          break;
        }
        Object.assign(outputs, { [step.id]: stepResult.output });
      }
      await this.finishRun(runId, runError);
    } catch (error) {
      this.logger.error(`run: runId=${runId} aborted: ${describeError(error)}`);
      await this.finishRun(runId, CHAIN_RUN_ABORTED_MESSAGE).catch((failure: unknown) => {
        // The row stays RUNNING without a heartbeat, so the orphan sweep closes it.
        this.logger.error(`run: runId=${runId} could not be closed: ${describeError(failure)}`);
      });
    } finally {
      clearInterval(heartbeat);
    }
  }

  private async finishRun(runId: string, runError: string | null): Promise<void> {
    const status = runError === null ? 'COMPLETED' : 'FAILED';
    await this.chainRepo.updateRun(runId, { status, error: runError, finishedAt: new Date() });
    this.logger.log(`run: runId=${runId} status=${status}`);
  }

  private async beat(runId: string): Promise<void> {
    try {
      await this.chainRepo.touchRunningRun(runId);
    } catch (error) {
      this.logger.warn(`run: runId=${runId} heartbeat failed: ${describeError(error)}`);
    }
  }

  // Executes one step. Returns { ok, output } on success or
  // { ok: false, error } on any failure (the run stops on the first).
  private async executeStep(
    userId: string,
    runId: string,
    step: ChainStep,
    index: number,
    outputs: ChainStepOutputs,
  ): Promise<{ ok: true; output: Record<string, unknown> } | { ok: false; error: string }> {
    const stepRow = await this.chainRepo.createStep({
      runId,
      stepId: step.id,
      stepIndex: index,
      connectorId: step.connectorId,
      actionType: step.actionType,
      status: 'RUNNING',
      startedAt: new Date(),
    });

    const fail = async (error: string): Promise<{ ok: false; error: string }> => {
      await this.chainRepo.updateStep(stepRow.id, {
        status: 'FAILED',
        error,
        errorClass: classifyChainStepError(error),
        finishedAt: new Date(),
      });
      return { ok: false, error: `step ${step.id}: ${error}` };
    };

    const { payload, unresolved } = resolveChainPayload(step.payload, outputs);
    if (unresolved.length > 0) {
      return fail(`unresolved placeholders: ${unresolved.join(', ')}`);
    }

    // Nothing has been sent yet, so a failure here must stay resumable.
    const writer = await this.resolveWriter(userId, step).catch((error: unknown) => {
      this.logger.error(`run: runId=${runId} step could not start: ${describeError(error)}`);
      return CHAIN_RUN_ABORTED_MESSAGE;
    });
    if (typeof writer === 'string') {
      return fail(writer);
    }
    const { adapter, accessToken } = writer;

    let result: WriteActionResult | undefined;
    try {
      result = await adapter.executeWriteAction?.(accessToken, step.actionType, payload);
    } catch (error) {
      return fail(describeError(error));
    }
    // Outside the try: the write has been sent. If recording it fails, the step stays RUNNING, which
    // resume() treats as in doubt, instead of FAILED, which it would send again.
    if (!result?.success) {
      const errorMessage = result?.errorMessage ?? 'adapter returned success=false';
      await this.chainRepo.updateStep(stepRow.id, {
        status: 'FAILED',
        resolvedPayload: payload as InputJsonValue,
        error: errorMessage,
        errorClass: classifyChainStepError(errorMessage),
        finishedAt: new Date(),
      });
      return { ok: false, error: `step ${step.id}: ${errorMessage}` };
    }
    // The output object later steps can reference via placeholders.
    const output: Record<string, unknown> = {
      externalId: result.externalId ?? null,
      url: result.url ?? null,
      metadata: result.metadata ?? {},
    };
    await this.chainRepo.updateStep(stepRow.id, {
      status: 'SUCCEEDED',
      resolvedPayload: payload as InputJsonValue,
      output: output as InputJsonValue,
      finishedAt: new Date(),
    });
    return { ok: true, output };
  }

  // The adapter and token a step writes with, or the reason it may not write.
  private async resolveWriter(
    userId: string,
    step: ChainStep,
  ): Promise<{ adapter: WorkspaceAdapter; accessToken: string } | string> {
    const canPropose = await this.accessService.can(
      userId,
      step.connectorId,
      ConnectorAction.PROPOSE_AI_ACTION,
    );
    if (!canPropose) {
      return `no access to connector ${step.connectorId}`;
    }

    const connector = await this.connectorRepo.findById(step.connectorId);
    if (!connector?.encryptedTokens) {
      return `connector ${step.connectorId} missing or unauthenticated`;
    }
    let accessToken: string | null;
    try {
      accessToken = await this.tokenRefresh.getValidAccessToken(connector);
    } catch (error) {
      return describeError(error);
    }
    if (!accessToken) {
      return `could not resolve a valid token for connector ${step.connectorId}`;
    }

    const adapter = this.adapterFactory.getAdapter(
      connector.provider as WorkspaceProvider as ProviderEnum,
    );
    return adapter.executeWriteAction === undefined
      ? `provider ${connector.provider} has no executeWriteAction`
      : { adapter, accessToken };
  }

  private async buildRunView(runId: string): Promise<ChainRunView> {
    const run = await this.chainRepo.findRunWithSteps(runId);
    if (run === null) {
      throw new BusinessException(
        'workspace.chain.run_not_found',
        'NOT_FOUND',
        HttpStatus.NOT_FOUND,
      );
    }
    return {
      id: run.id,
      chainId: run.chainId,
      status: run.status,
      error: run.error,
      wasResumed: run.wasResumed,
      startedAt: run.startedAt?.toISOString() ?? null,
      finishedAt: run.finishedAt?.toISOString() ?? null,
      steps: run.steps.map((s) => ({
        stepId: s.stepId,
        stepIndex: s.stepIndex,
        connectorId: s.connectorId,
        actionType: s.actionType,
        status: s.status,
        resolvedPayload: (s.resolvedPayload as Record<string, unknown> | null) ?? null,
        output: (s.output as Record<string, unknown> | null) ?? null,
        error: s.error,
        errorClass: s.errorClass,
      })),
    };
  }
}
