import type { WatchdogTimelineTranslation } from './watchdog-timeline-i18n.types';

/** `adminWatchdog.address.*`: grouped attack runs, the "Refused at edge" view and address profiles. */
export type WatchdogAddressTranslation = {
  campaign: {
    label: string;
    requests: string;
    spanSeconds: string;
    spanMinutes: string;
    spanHours: string;
    paths: string;
    sources: string;
    family: string;
    pathsTitle: string;
  };
  views: {
    label: string;
    alerts: string;
    refusedAtEdge: string;
    refusedNote: string;
  };
  profile: {
    title: string;
    open: string;
    back: string;
    loading: string;
    failed: string;
    invalid: string;
    databaseMissing: string;
    location: string;
    country: string;
    asn: string;
    organisation: string;
    unknown: string;
    tags: string;
    activity: string;
    firstSeen: string;
    lastSeen: string;
    events: string;
    byKind: string;
    outcomes: string;
    bans: string;
    recent: string;
    none: string;
  };
  timeline: WatchdogTimelineTranslation;
  tag: {
    cloudProvider: string;
    knownScanner: string;
    torExit: string;
    previouslyBanned: string;
  };
};
