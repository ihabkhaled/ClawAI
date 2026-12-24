/**
 * Where a "connect this platform first" request stands, as plugin-service reports it. The same strings it
 * sends from `POST /internal/plugins/connect-requests/:id/wait`.
 */
export enum PluginConnectState {
  PENDING = 'PENDING',
  CONNECTED = 'CONNECTED',
  DECLINED = 'DECLINED',
  EXPIRED = 'EXPIRED',
}

/** How a connect pause ended. STOPPED is the user's own Stop; SKIPPED is "nothing to show, carry on". */
export enum PluginConnectOutcome {
  CONNECTED = 'CONNECTED',
  DECLINED = 'DECLINED',
  EXPIRED = 'EXPIRED',
  UNAVAILABLE = 'UNAVAILABLE',
  STOPPED = 'STOPPED',
  SKIPPED = 'SKIPPED',
}
