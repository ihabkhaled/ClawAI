import {
  QUERY_POLL_ERROR_MAX_ATTEMPTS,
  QUERY_POLL_LIVE_MS,
} from '@/constants/query-policy.constants';
import {
  CHAIN_RUN_ABORTED_ERROR_TEXT,
  CHAIN_RUN_FOLLOW_MAX_POLLS,
} from '@/constants/workspace-chain.constants';
import { WorkspaceChainRunStatus } from '@/enums/workspace-chain-run-status.enum';
import type { ChainRunPollState, ChainRunView, WorkspaceChainRun } from '@/types';
import type { TranslateFunction } from '@/types/i18n.types';

/** A run's stored error: a step's own text as it came, the server's fixed abort text in words. */
export function chainRunErrorText(error: string, t: TranslateFunction): string {
  return error === CHAIN_RUN_ABORTED_ERROR_TEXT ? t('codeLabels.chainRun.aborted') : error;
}

/**
 * One refusal code covers two cases and the response does not say which. A run the server refused to resume and
 * left FAILED was cut off mid-step by a restart; in every other case it is running or already finished.
 */
export function isRunLeftInterrupted(runs: WorkspaceChainRun[], runId: string): boolean {
  return runs.some((run) => run.id === runId && run.status === WorkspaceChainRunStatus.FAILED);
}

/** A long chain answers RUNNING and finishes on the server: these are the runs to keep asking about. */
export function runningChainViews(views: Record<string, ChainRunView>): ChainRunView[] {
  return Object.values(views).filter((view) => view.status === WorkspaceChainRunStatus.RUNNING);
}

/** The next poll of a followed run, or false once it ended. Bounded on errors and on count. */
export function chainRunPollInterval(state: ChainRunPollState, runId: string): number | false {
  const run = state.data?.find((entry) => entry.id === runId);
  const hasEnded = run !== undefined && run.status !== WorkspaceChainRunStatus.RUNNING;
  const isOverBudget =
    state.errorUpdateCount >= QUERY_POLL_ERROR_MAX_ATTEMPTS ||
    state.dataUpdateCount >= CHAIN_RUN_FOLLOW_MAX_POLLS;
  return hasEnded || isOverBudget ? false : QUERY_POLL_LIVE_MS;
}

/** Each row's view, with the outcome the run list reports for the runs that have ended since. */
export function mergeFollowedRuns(
  views: Record<string, ChainRunView>,
  runs: WorkspaceChainRun[],
): Record<string, ChainRunView> {
  return Object.fromEntries(
    Object.entries(views).map(([chainId, view]) => {
      const run = runs.find((entry) => entry.id === view.id);
      return [
        chainId,
        run === undefined || run.status === WorkspaceChainRunStatus.RUNNING
          ? view
          : {
              ...view,
              status: run.status,
              error: run.error,
              wasResumed: run.wasResumed,
              finishedAt: run.finishedAt,
            },
      ];
    }),
  );
}
