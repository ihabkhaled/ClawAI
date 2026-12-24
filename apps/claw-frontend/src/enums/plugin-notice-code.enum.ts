/** Why a mentioned plugin did not run (chat-service `PluginNoticeCode`), or what its turn did not do. */
export enum PluginNoticeCode {
  SERVICE_UNAVAILABLE = 'PLUGIN_SERVICE_UNAVAILABLE',
  NO_TOOLS = 'PLUGIN_NO_TOOLS',
  CONSENT_NOT_AVAILABLE = 'PLUGIN_CONSENT_NOT_AVAILABLE',
  LIMIT_REACHED = 'PLUGIN_LIMIT_REACHED',
  SERVER_UNAVAILABLE = 'PLUGIN_SERVER_UNAVAILABLE',
  SERVER_NEEDS_REVIEW = 'PLUGIN_SERVER_NEEDS_REVIEW',
  /** From `metadata.platformNoChange`: no change ran in a connected app, whatever the answer says. */
  PLATFORM_NO_CHANGE = 'PLATFORM_NO_CHANGE',
  /** From `metadata.platformReadFailed`: a read in a connected app failed, so the answer may not come from it. */
  PLATFORM_READ_FAILED = 'PLATFORM_READ_FAILED',
}
