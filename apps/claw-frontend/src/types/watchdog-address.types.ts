import type { TranslateFunction } from './i18n.types';
import type { WatchdogLoadError } from './security-watchdog.types';
import type { WatchdogBan } from './watchdog-attack.types';
import type { WatchdogFacetValue } from './watchdog-explorer.types';
import type { WatchdogTimelineController } from './watchdog-timeline.types';

export type WatchdogAddressLocation = {
  country: string | null;
  asn: number | null;
  organisation: string | null;
};

export type WatchdogAddressActivity = {
  id: string;
  detectedAt: string;
  kind: string;
  summary: string;
  outcome: string | null;
};

/** `GET /admin/watchdog/addresses/:ip`: what our own data knows about one address. */
export type WatchdogAddressProfileData = {
  address: string;
  /** False when no offline address database is installed, so the location is unknown. */
  databaseAvailable: boolean;
  location: WatchdogAddressLocation | null;
  tags: string[];
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  events: number;
  alertsByKind: WatchdogFacetValue[];
  outcomes: WatchdogFacetValue[];
  bans: WatchdogBan[];
  recent: WatchdogAddressActivity[];
};

export type WatchdogAddressPageController = {
  t: TranslateFunction;
  address: string;
  isValidAddress: boolean;
  data: WatchdogAddressProfileData | null;
  isLoading: boolean;
  isError: boolean;
  error: WatchdogLoadError | null;
  retry: () => void;
  timeline: WatchdogTimelineController;
};

export type WatchdogAddressLinkProps = {
  address: string;
  /** The link text; the address itself when left out. */
  label?: string;
  /** What to show when the source is not an IP address. */
  fallback?: string;
};

export type WatchdogAddressProfileProps = {
  data: WatchdogAddressProfileData;
  t: TranslateFunction;
};

export type WatchdogAddressCountsProps = {
  title: string;
  items: readonly WatchdogFacetValue[];
  asOutcomes?: boolean;
  asKinds?: boolean;
  t: TranslateFunction;
};
