import { WatchdogSelfTestStatus } from '@/enums/watchdog-self-test-status.enum';
import type { WatchdogDashboardFunnelData } from '@/types/watchdog-dashboard.types';

export const WATCHDOG_DASHBOARD_HOURS = 24;

/** The funnel from top to bottom. */
export const WATCHDOG_FUNNEL_ORDER: readonly (keyof WatchdogDashboardFunnelData)[] = [
  'attackRequests',
  'refusedAtEdge',
  'reachedApp',
  'served',
];

/** Heatmap shades from empty to busiest. The count is printed in every cell as well. */
export const WATCHDOG_HEAT_CLASSES: readonly string[] = [
  'bg-transparent',
  'bg-primary/10',
  'bg-primary/20',
  'bg-primary/30',
  'bg-primary/40',
];

export const WATCHDOG_SELF_TEST_VARIANTS = {
  [WatchdogSelfTestStatus.PASSED]: 'success',
  [WatchdogSelfTestStatus.FAILED]: 'destructive',
  [WatchdogSelfTestStatus.NEVER]: 'warning',
} as const;

export const WATCHDOG_SELF_TEST_LABEL_KEYS: Readonly<Record<WatchdogSelfTestStatus, string>> = {
  [WatchdogSelfTestStatus.PASSED]: 'adminWatchdog.dashboard.selfTest.passed',
  [WatchdogSelfTestStatus.FAILED]: 'adminWatchdog.dashboard.selfTest.failed',
  [WatchdogSelfTestStatus.NEVER]: 'adminWatchdog.dashboard.selfTest.never',
};

/**
 * Signature category ids as the service writes their names (`signature-families.constants.ts`). These
 * are technical names, the same in every language.
 */
export const WATCHDOG_SIGNATURE_FAMILY_NAMES: ReadonlyMap<string, string> = new Map([
  ['sqli', 'SQL-injection'],
  ['xss', 'XSS'],
  ['path-traversal', 'Path-traversal'],
  ['command-injection', 'Command-injection'],
  ['ssrf', 'SSRF'],
  ['jndi', 'JNDI/Log4Shell'],
  ['template-injection', 'Template-injection'],
  ['php-wrapper', 'PHP wrapper/remote-include'],
  ['nosql', 'NoSQL-injection'],
  ['crlf', 'CRLF/header-injection'],
  ['prototype-pollution', 'Prototype-pollution'],
  ['known-cve', 'Known-CVE path'],
]);

/** The two buckets the service names itself. */
export const WATCHDOG_FAMILY_LABEL_KEYS: ReadonlyMap<string, string> = new Map([
  ['other', 'adminWatchdog.dashboard.families.other'],
  ['unknown', 'adminWatchdog.dashboard.families.unknown'],
]);
