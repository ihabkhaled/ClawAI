import { lookupSessionState, type SessionStateLookup } from '../alerting/http/session-state-lookup';
import { getWatcherSnapshot } from '../self-protection/watcher-reporter';
import { mongoExploitWatchStore, type ExploitWatchStore } from './cve-watch/exploit-watch-job';
import { countNewAlerts, type AlertCounter } from './deployments/deployment-impact';
import { mongoDeploymentStore, type DeploymentStore } from './deployments/deployment-job';
import { mongoExposureStore } from './exposure/exposure-job';
import { loadExposureTarget } from './exposure/exposure-target';
import type { ExposureStore } from './exposure/exposure.types';
import { readJobStatuses } from './job-status';
import { mongoOnCallReader, type OnCallReader } from './on-call';
import { mongoPostureReader, type PostureReader, type PostureState } from './posture/posture-facts';
import { mongoPostureStore, type PostureDeps, type PostureStore } from './posture/posture-month';
import { summariseWatcherStatus, type WatcherStatusSummary } from './watcher-status';

export interface OperationsDeps {
  sessions: SessionStateLookup;
  now: () => Date;
  watchers: (now: Date) => WatcherStatusSummary;
  onCall: OnCallReader;
  exposureTarget: () => string | null;
  exposure: ExposureStore;
  exploitWatch: Pick<ExploitWatchStore, 'load'>;
  deployments: Pick<DeploymentStore, 'latest'>;
  countAlerts: AlertCounter;
  postureReader: PostureReader;
  postureStore: PostureStore;
}

export function currentWatcherStatus(now: Date): WatcherStatusSummary {
  return summariseWatcherStatus(
    getWatcherSnapshot(),
    readJobStatuses(),
    now,
    process.uptime() * 1000,
  );
}

export function defaultOperationsDeps(): OperationsDeps {
  return {
    sessions: lookupSessionState,
    now: () => new Date(),
    watchers: currentWatcherStatus,
    onCall: mongoOnCallReader,
    exposureTarget: () => loadExposureTarget(),
    exposure: mongoExposureStore,
    exploitWatch: mongoExploitWatchStore,
    deployments: mongoDeploymentStore,
    countAlerts: countNewAlerts,
    postureReader: mongoPostureReader,
    postureStore: mongoPostureStore,
  };
}

export function postureDeps(deps: OperationsDeps): PostureDeps {
  return {
    reader: deps.postureReader,
    store: deps.postureStore,
    state: async (now: Date): Promise<PostureState> => ({
      watchers: deps.watchers(now),
      exposure: await deps.exposure.load(),
      probedCves: (await deps.exploitWatch.load())?.rows ?? [],
    }),
  };
}
