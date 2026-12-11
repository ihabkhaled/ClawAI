import { randomUUID } from 'node:crypto';
import { open, stat } from 'node:fs/promises';
import type { WatchdogEvent } from '../../shared/event-bus';
import { getDatabase } from '../../shared/mongo-client';
import { reportJobActive, reportJobIdle } from '../job-status';
import { parseDeployHistory, type Deployment } from './deploy-history';

/** The server's `.deploy` directory, mounted read-only (docker compose, `security-watchdog`). */
export const DEPLOY_HISTORY_PATH = '/deploy-state/history.log';
/** Only the end of the file is read; one line is under 3 KB. */
const TAIL_BYTES = 256 * 1024;
/** Older deployments are stored but not put on the event timeline (a first run reads a long file). */
const EVENT_MAX_AGE_MS = 30 * 24 * 3_600_000;
export const DEPLOYMENTS_COLLECTION = 'watchdog_deployments';

interface DeploymentDocument extends Deployment {
  _id: string;
}

export interface DeploymentStore {
  /** True when this deployment was not stored before. */
  addIfNew(deployment: Deployment): Promise<boolean>;
  latest(limit: number): Promise<Deployment[]>;
}

export const mongoDeploymentStore: DeploymentStore = {
  async addIfNew(deployment) {
    const result = await (
      await getDatabase()
    )
      .collection<DeploymentDocument>(DEPLOYMENTS_COLLECTION)
      .updateOne(
        { _id: `${deployment.at.toISOString()} ${deployment.sha}` },
        { $setOnInsert: { ...deployment } },
        { upsert: true },
      );
    return result.upsertedCount > 0;
  },
  async latest(limit) {
    return (await getDatabase())
      .collection<DeploymentDocument>(DEPLOYMENTS_COLLECTION)
      .find({}, { projection: { _id: 0 } })
      .sort({ at: -1 })
      .limit(limit)
      .toArray();
  },
};

/** The last part of the history file, whole lines only; null when there is no file. */
export async function readDeployHistoryTail(filePath: string): Promise<string | null> {
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a constant path, or a test's.
    const { size } = await stat(filePath);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- same path as the stat above.
    const handle = await open(filePath, 'r');
    try {
      const start = Math.max(0, size - TAIL_BYTES);
      const buffer = Buffer.alloc(size - start);
      await handle.read(buffer, 0, buffer.length, start);
      const text = buffer.toString('utf8');
      return start === 0 ? text : text.slice(text.indexOf('\n') + 1);
    } finally {
      await handle.close();
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw error;
  }
}

function toEvent(deployment: Deployment): WatchdogEvent {
  const short = deployment.sha.slice(0, 9);
  return {
    id: randomUUID(),
    domain: 'container',
    severity: 'info',
    source: 'deployment',
    detectedAt: deployment.at.toISOString(),
    summary: `Deployment ${short}: ${deployment.services.join(', ') || 'no service changed'}`,
    rawEvidence: { kind: 'deployment', sha: deployment.sha, services: deployment.services },
  };
}

export interface DeploymentJobDeps {
  read: () => Promise<string | null>;
  store: DeploymentStore;
  emit: (event: WatchdogEvent) => void;
  now: () => Date;
}

/** Stores each deployment once and marks the new ones on the event timeline. */
export async function runDeploymentJob(deps: DeploymentJobDeps): Promise<number> {
  const text = await deps.read();
  const now = deps.now();
  if (text === null) {
    reportJobIdle(
      'deployment-markers',
      'source-not-configured',
      'There is no deployment history file here, so deployments are not marked.',
      now,
    );
    return 0;
  }
  let added = 0;
  for (const deployment of parseDeployHistory(text)) {
    if (!(await deps.store.addIfNew(deployment))) continue;
    added += 1;
    if (now.getTime() - deployment.at.getTime() <= EVENT_MAX_AGE_MS) {
      deps.emit(toEvent(deployment));
    }
  }
  reportJobActive('deployment-markers', 'Reading the deployment history.', now);
  return added;
}
