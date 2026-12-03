'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  WORKSPACE_CHAIN_RUN_STATUS_LABEL_KEYS,
  WORKSPACE_CHAIN_RUN_STATUS_VARIANT,
} from '@/constants/workspace-chain.constants';
import { WorkspaceChainRunStatus } from '@/enums/workspace-chain-run-status.enum';
import type { ChainRowProps } from '@/types';
import { codeLabel } from '@/utilities/code-label.utility';
import { chainRunErrorText } from '@/utilities/workspace-chain.utility';

export function ChainRow({
  chain,
  onRun,
  onViewRuns,
  isRunPending,
  lastRunView,
  t,
}: ChainRowProps): React.ReactElement {
  // A long run keeps going after its request answered: no second run of the same steps meanwhile.
  const isRunning = isRunPending || lastRunView?.status === WorkspaceChainRunStatus.RUNNING;
  return (
    <div className="flex flex-col gap-2 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className="font-medium">{chain.name}</span>
          {!chain.isEnabled ? (
            <Badge variant="outline" className="text-xs">
              {t('workspaceChains.chain.disabled')}
            </Badge>
          ) : null}
        </div>
        {chain.description !== null ? (
          <p className="text-muted-foreground text-xs">{chain.description}</p>
        ) : null}
        <p className="text-muted-foreground text-xs">
          {t('workspaceChains.chain.stepCount', { value: String(chain.dsl.steps.length) })}
        </p>
        {lastRunView !== null ? (
          <div className="flex items-center gap-2 text-xs">
            <Badge
              variant={
                WORKSPACE_CHAIN_RUN_STATUS_VARIANT[lastRunView.status as WorkspaceChainRunStatus] ??
                'outline'
              }
              className="text-xs"
            >
              {codeLabel(WORKSPACE_CHAIN_RUN_STATUS_LABEL_KEYS, lastRunView.status, t)}
            </Badge>
            {lastRunView.wasResumed ? (
              <span className="text-muted-foreground">{t('workspaceChains.chain.wasResumed')}</span>
            ) : null}
            {lastRunView.error !== null ? (
              <span className="text-destructive">{chainRunErrorText(lastRunView.error, t)}</span>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="flex shrink-0 gap-2">
        <Button size="sm" variant="outline" onClick={() => onViewRuns(chain.id)}>
          {t('workspaceChains.chain.viewRuns')}
        </Button>
        <Button size="sm" onClick={() => onRun(chain.id)} disabled={isRunning || !chain.isEnabled}>
          {isRunning ? t('workspaceChains.chain.running') : t('workspaceChains.chain.run')}
        </Button>
      </div>
    </div>
  );
}
