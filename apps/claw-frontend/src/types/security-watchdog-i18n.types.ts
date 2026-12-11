import type { WatchdogKindTranslation } from '@/types/watchdog-kind.types';

import type { WatchdogAddressTranslation } from './watchdog-address-i18n.types';
import type { WatchdogAttackTranslation } from './watchdog-attack-i18n.types';
import type { WatchdogDashboardTranslation } from './watchdog-dashboard-i18n.types';
import type { WatchdogExplorerTranslation } from './watchdog-explorer-i18n.types';
import type { WatchdogOperationsTranslation } from './watchdog-operations-i18n.types';
import type { WatchdogPagesTranslation } from './watchdog-pages-i18n.types';
import type {
  WatchdogAiTranslation,
  WatchdogResponseTranslation,
} from './watchdog-response-i18n.types';
import type { WatchdogRowFlaggingTranslation } from './watchdog-row-flagging.types';
import type { WatchdogSavedFilterTranslation } from './watchdog-saved-filter-i18n.types';
import type { WatchdogSignalsTranslation } from './watchdog-signals-i18n.types';
import type { WatchdogTriageTranslation } from './watchdog-triage-i18n.types';

/** `adminWatchdog.*`: the admin "Security watchdog" page (`/admin/security/watchdog`). */
export type AdminWatchdogTranslation = {
  operations: WatchdogOperationsTranslation;
  triage: WatchdogTriageTranslation;
  savedFilters: WatchdogSavedFilterTranslation;
  response: WatchdogResponseTranslation;
  rowFlagging: WatchdogRowFlaggingTranslation;
  ai: WatchdogAiTranslation;
  kinds: WatchdogKindTranslation;
  explorer: WatchdogExplorerTranslation;
  pages: WatchdogPagesTranslation;
  attack: WatchdogAttackTranslation;
  dashboard: WatchdogDashboardTranslation;
  signals: WatchdogSignalsTranslation;
  address: WatchdogAddressTranslation;
  title: string;
  description: string;
  sections: {
    heartbeats: string;
    alerts: string;
    actions: string;
  };
  heartbeats: {
    description: string;
    loadFailed: string;
    never: string;
    loading: string;
    lastHeartbeat: string;
    status: {
      ACTIVE: string;
      IDLE: string;
      SILENCED: string;
      UNKNOWN: string;
    };
    domains: {
      LOG: string;
      NETWORK: string;
      NGINX: string;
      CONTAINER: string;
      MCP: string;
      FAIL2BAN: string;
      HOST: string;
      DB_POSTGRES: string;
      DB_REDIS: string;
      DB_MONGO: string;
      CERT: string;
      VULN: string;
    };
  };
  alerts: {
    loading: string;
    loadFailed: string;
    empty: string;
    emptyDescription: string;
    emptyUnverified: string;
    noneButNotMonitored: string;
    someNotMonitoring: string;
    notMonitoringLine: string;
    occurrence: string;
    status: {
      stored: string;
      emailFailed: string;
    };
    severity: {
      LOW: string;
      MEDIUM: string;
      HIGH: string;
      CRITICAL: string;
    };
    acknowledge: string;
    acknowledging: string;
    acknowledged: string;
    ackFailed: string;
  };
  errors: {
    sessionRevoked: string;
    passwordChangeRequired: string;
    sessionCheckUnavailable: string;
    unauthorized: string;
    forbidden: string;
    detail: string;
  };
  actions: {
    loading: string;
    loadFailed: string;
    empty: string;
    emptyDescription: string;
    dryRun: string;
    outcome: {
      SIMULATED: string;
      SUCCEEDED: string;
      FAILED: string;
    };
  };
};

export type SecurityWatchdogLocaleTranslation = {
  navigationLabel: string;
  admin: AdminWatchdogTranslation;
};
