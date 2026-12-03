import { WorkspaceChainRunStatus } from '@/enums/workspace-chain-run-status.enum';

/** The fixed text workspace-service stores on a run its own bookkeeping ended (never a provider error). */
export const CHAIN_RUN_ABORTED_ERROR_TEXT = 'chain run stopped unexpectedly';

export const WORKSPACE_CHAIN_RUN_STATUS_LABEL_KEYS: Readonly<Record<string, string>> =
  Object.freeze(
    Object.fromEntries(
      Object.values(WorkspaceChainRunStatus).map((status) => [
        status,
        `codeLabels.chainRun.statuses.${status}`,
      ]),
    ),
  );

// The most polls spent following one chain's runs: an hour at QUERY_POLL_LIVE_MS.
export const CHAIN_RUN_FOLLOW_MAX_POLLS = 720;

export const WORKSPACE_CHAIN_RUN_STATUS_VARIANT: Record<
  WorkspaceChainRunStatus,
  'default' | 'secondary' | 'destructive' | 'outline'
> = {
  [WorkspaceChainRunStatus.COMPLETED]: 'default',
  [WorkspaceChainRunStatus.RUNNING]: 'secondary',
  [WorkspaceChainRunStatus.PENDING]: 'outline',
  [WorkspaceChainRunStatus.FAILED]: 'destructive',
};
