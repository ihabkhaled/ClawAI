export enum WatchdogSkipReason {
  PROTECTED_NETWORK = 'protected-network',
  OWN_ADDRESS = 'own-address',
  SEARCH_CRAWLER = 'search-crawler',
  CRAWLER_RANGES_UNAVAILABLE = 'crawler-ranges-unavailable',
  RECENT_ADMIN = 'recent-admin',
  ADMIN_CHECK_UNAVAILABLE = 'admin-check-unavailable',
  UNBLOCKED_BY_ADMIN = 'unblocked-by-admin',
  ACTIVE_CAP = 'active-cap',
  HOURLY_CAP = 'hourly-cap',
}
