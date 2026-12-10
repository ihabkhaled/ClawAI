import type { SmtpConfig } from '@claw/shared-utilities/email';
import {
  WATCHDOG_ALERT_BACKLOG_RETENTION_DAYS_DEFAULT,
  WATCHDOG_ALERT_DIGEST_INTERVAL_MS_DEFAULT,
  WATCHDOG_ALERTING_HTTP_PORT_DEFAULT,
  WATCHDOG_DASHBOARD_ALERTS_PATH,
} from './constants/alerting.constants';

/**
 * The one dedicated config reader for the alerting module (baseline rule: "no `process.env`
 * outside a dedicated config reader"). Every other file in `src/alerting/` reads configuration
 * through this file, never `process.env` directly.
 */

export interface WatchdogAlertEmailConfig {
  smtp: SmtpConfig;
  from: string;
  to: string;
}

export interface WatchdogWebhookConfig {
  url: string;
  secret: string | null;
}

/** UTC hours; `start` is inside the quiet window, `end` is not. The window may cross midnight. */
export interface QuietHours {
  start: number;
  end: number;
}

const RENOTIFY_AFTER_MINUTES_DEFAULT = 60;
const QUIET_HOURS_FORMAT = /^(\d{1,2})-(\d{1,2})$/;

/** Reads `WATCHDOG_ALERT_DIGEST_INTERVAL_MS`, falling back to the default (1 day) on anything
 *  missing, non-numeric or non-positive. */
export function getDigestIntervalMs(): number {
  const raw = process.env['WATCHDOG_ALERT_DIGEST_INTERVAL_MS'];
  const parsed = raw === undefined || raw === '' ? Number.NaN : Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : WATCHDOG_ALERT_DIGEST_INTERVAL_MS_DEFAULT;
}

/** Port the alerting HTTP surface (admin list/ack routes) listens on, internal network only. */
export function getAlertingHttpPort(): number {
  const raw = process.env['WATCHDOG_ALERTING_HTTP_PORT'];
  const parsed = raw === undefined || raw === '' ? Number.NaN : Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : WATCHDOG_ALERTING_HTTP_PORT_DEFAULT;
}

/** The secret every other service's `AuthGuard` verifies a user access token against. Shared
 *  platform-wide, not a new var this module invents. Null when unset — callers fail closed. */
export function getJwtSecret(): string | null {
  const secret = process.env['JWT_SECRET'];
  return secret === undefined || secret.trim() === '' ? null : secret;
}

/** Base URL the dashboard link in an alert email points into. Shared platform-wide var. */
export function getPublicSiteUrl(): string {
  return process.env['PUBLIC_SITE_URL'] ?? 'https://claw.ai';
}

/**
 * The exact `CONTACT_EMAIL_*` contract `AuthEmailAdapter.sendDeploymentNotification` already
 * reads in `claw-auth-service` — reused rather than inventing a second set of email env vars.
 * Null when delivery is not configured; callers must treat that as "skip the send," not an error.
 */
export function getContactEmailConfig(): WatchdogAlertEmailConfig | null {
  const env = process.env;
  if (
    env['CONTACT_EMAIL_ENABLED'] !== 'true' ||
    env['CONTACT_EMAIL_PROVIDER'] !== 'smtp' ||
    env['CONTACT_SMTP_HOST'] === undefined ||
    env['CONTACT_SMTP_USER'] === undefined ||
    env['CONTACT_SMTP_PASS'] === undefined ||
    env['CONTACT_EMAIL_FROM'] === undefined ||
    env['CONTACT_EMAIL_TO'] === undefined
  ) {
    return null;
  }
  const portRaw = env['CONTACT_SMTP_PORT'];
  const parsedPort = portRaw === undefined ? Number.NaN : Number(portRaw);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 587;
  return {
    smtp: {
      host: env['CONTACT_SMTP_HOST'],
      port,
      secure: env['CONTACT_SMTP_SECURE'] === 'true',
      user: env['CONTACT_SMTP_USER'],
      pass: env['CONTACT_SMTP_PASS'],
    },
    from: env['CONTACT_EMAIL_FROM'],
    to: env['CONTACT_EMAIL_TO'],
  };
}

/** The admin page every notification links to. */
export function getDashboardUrl(): string {
  return new URL(WATCHDOG_DASHBOARD_ALERTS_PATH, getPublicSiteUrl()).toString();
}

/** `WATCHDOG_WEBHOOK_URL` and `WATCHDOG_WEBHOOK_SECRET`. Null when no URL is set: the channel is off.
 *  The URL is validated when it is used (https and a public address only). */
export function getWebhookConfig(): WatchdogWebhookConfig | null {
  const url = process.env['WATCHDOG_WEBHOOK_URL']?.trim() ?? '';
  if (url === '') {
    return null;
  }
  const secret = process.env['WATCHDOG_WEBHOOK_SECRET']?.trim() ?? '';
  return { url, secret: secret === '' ? null : secret };
}

/** `WATCHDOG_QUIET_HOURS_UTC`, for example `22-07`. Unset or unreadable means no quiet hours. */
export function getQuietHours(): QuietHours | null {
  const match = QUIET_HOURS_FORMAT.exec(process.env['WATCHDOG_QUIET_HOURS_UTC']?.trim() ?? '');
  if (match === null) {
    return null;
  }
  const start = Number(match[1]);
  const end = Number(match[2]);
  return start < 24 && end < 24 && start !== end ? { start, end } : null;
}

/** `WATCHDOG_RENOTIFY_AFTER_MINUTES`: remind once about an unacknowledged high alert. 0 turns it off. */
export function getRenotifyAfterMinutes(): number {
  const raw = process.env['WATCHDOG_RENOTIFY_AFTER_MINUTES'];
  const parsed = raw === undefined || raw.trim() === '' ? Number.NaN : Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : RENOTIFY_AFTER_MINUTES_DEFAULT;
}

/** auth-service's base URL, without a trailing slash. Shared platform-wide var; null when unset. */
export function getAuthServiceUrl(): string | null {
  const raw = process.env['AUTH_SERVICE_URL'];
  if (raw === undefined || raw.trim() === '') {
    return null;
  }
  let end = raw.length;
  while (end > 0 && raw[end - 1] === '/') {
    end -= 1;
  }
  return raw.slice(0, end);
}

/** The shared service-to-service secret. Null when unset, so callers fail closed. */
export function getInterServiceAuthToken(): string | null {
  const token = process.env['INTER_SERVICE_AUTH_TOKEN'];
  return token === undefined || token.trim() === '' ? null : token;
}

/** Backlog horizon for the events poller: the same `WATCHDOG_RETENTION_DAYS` retention uses. */
export function getAlertBacklogRetentionDays(): number {
  const raw = process.env['WATCHDOG_RETENTION_DAYS'];
  const parsed = raw === undefined || raw === '' ? Number.NaN : Number(raw);
  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : WATCHDOG_ALERT_BACKLOG_RETENTION_DAYS_DEFAULT;
}
