import type { WATCHDOG_KINDS } from '@/constants/watchdog-kind.constants';

export type WatchdogKindTranslation = Record<(typeof WATCHDOG_KINDS)[number], string>;
