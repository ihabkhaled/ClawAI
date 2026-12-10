/** `adminWatchdog.address.timeline.*`: everything one address did, newest first. */
export type WatchdogTimelineTranslation = {
  title: string;
  note: string;
  loading: string;
  failed: string;
  empty: string;
  older: string;
  loadingOlder: string;
  type: {
    request: string;
    alert: string;
    ban: string;
    signIn: string;
    other: string;
  };
};
