/**
 * Events this service publishes on claw.events (plugins design, section 7). Local until a consumer
 * needs them from `EventPattern` in @claw/shared-types; the strings are the contract.
 */
export enum PluginEventPattern {
  INSTALLED = 'plugin.installed',
  UNINSTALLED = 'plugin.uninstalled',
  INVOKED = 'plugin.invoked',
  SERVER_REGISTERED = 'plugin.server.registered',
  SERVER_NEEDS_REVIEW = 'plugin.server.needs_review',
}
