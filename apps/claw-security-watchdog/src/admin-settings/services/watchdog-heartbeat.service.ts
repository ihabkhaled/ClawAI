import type { IncomingMessage } from 'node:http';
import { WATCHDOG_HEARTBEAT_PATH } from '../constants/watchdog-admin-settings.constants.js';
import type { WatchdogHeartbeatInfo } from '../types/watchdog-settings.types.js';

/** Builds the absolute heartbeat URL from the live request's own Host header, never a guessed/hardcoded origin. */
function resolveOrigin(request: IncomingMessage): string {
  const forwardedProto = request.headers['x-forwarded-proto'];
  const proto =
    typeof forwardedProto === 'string' ? forwardedProto.split(',')[0]?.trim() : undefined;
  const host = request.headers['host'] ?? 'localhost';
  return `${proto ?? 'https'}://${host}`;
}

/**
 * Read-only display of the self-protection heartbeat other agents built,
 * plus copyable setup steps for an external monitor. This module does not
 * own or implement `/health/heartbeat` itself.
 */
export function buildWatchdogHeartbeatInfo(request: IncomingMessage): WatchdogHeartbeatInfo {
  const heartbeatUrl = `${resolveOrigin(request)}${WATCHDOG_HEARTBEAT_PATH}`;
  return {
    heartbeatUrl,
    setupInstructions: [
      `UptimeRobot: New Monitor -> HTTP(s) -> URL: ${heartbeatUrl} -> Interval: 5 minutes -> Alert contact: your on-call email/SMS.`,
      `cron-job.org: Create cronjob -> URL: ${heartbeatUrl} -> Execution schedule: every 5 minutes -> Notifications: on failure.`,
      'Either monitor should alert when this URL stops responding with 2xx — that absence is itself a signal the watchdog process is down.',
    ],
  };
}
