import type { DashboardRaw } from '../../dashboard.types';

export function emptyDashboardRaw(): DashboardRaw {
  return {
    outcomes: [],
    attackers: [],
    bannedSources: [],
    families: [],
    hours: [],
    attention: [],
    acknowledgements: [],
    selfTest: { lastOkAt: null, lastFailedAt: null, logToAlertSeconds: null },
  };
}
