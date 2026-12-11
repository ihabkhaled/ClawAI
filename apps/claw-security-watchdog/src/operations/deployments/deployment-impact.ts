/** Change correlation: how many new alerts each deployment was followed by, against the hour before. */
import { WATCHDOG_ALERTS_OWN_COLLECTION } from '../../alerting/constants/alerting.constants';
import { getDatabase } from '../../shared/mongo-client';
import type { Deployment } from './deploy-history';

export const IMPACT_WINDOW_MS = 3_600_000;
const COUNT_CAP = 1_000;

export interface DeploymentImpact {
  at: string;
  sha: string;
  services: string[];
  alertsHourBefore: number;
  alertsHourAfter: number;
}

export type AlertCounter = (from: Date, to: Date) => Promise<number>;

/** New threat alerts first raised in the window. Monitoring gaps are expected during a restart. */
export const countNewAlerts: AlertCounter = async (from, to) =>
  (await getDatabase())
    .collection(WATCHDOG_ALERTS_OWN_COLLECTION)
    .countDocuments(
      { createdAt: { $gte: from, $lt: to }, category: { $ne: 'monitoring-gap' } },
      { limit: COUNT_CAP, maxTimeMS: 15_000 },
    );

export function withImpact(
  deployments: readonly Deployment[],
  count: AlertCounter,
): Promise<DeploymentImpact[]> {
  return Promise.all(
    deployments.map(async ({ at, sha, services }) => ({
      at: at.toISOString(),
      sha,
      services,
      alertsHourBefore: await count(new Date(at.getTime() - IMPACT_WINDOW_MS), at),
      alertsHourAfter: await count(at, new Date(at.getTime() + IMPACT_WINDOW_MS)),
    })),
  );
}
