import { createSmtpEmailTransport } from '@claw/shared-utilities/email';
import { logger } from '../../shared/logger';
import { getContactEmailConfig, getPublicSiteUrl } from '../config';
import { WATCHDOG_DASHBOARD_ALERTS_PATH } from '../constants/alerting.constants';
import {
  renderDigestEmail,
  renderImmediateAlertEmail,
} from '../utilities/alert-email-copy.utility';
import type { WatchdogAlertSummary } from '../types/alerting.types';
import type { WatchdogAlertMailerPort } from '../types/ports.types';

/**
 * Sends the two admin-facing emails alerting ever sends: one immediate email per high-severity
 * finding, and one periodic digest for everything low-severity. Reuses the exact SMTP transport
 * `claw-auth-service`'s `AuthEmailAdapter` uses (`createSmtpEmailTransport` from
 * `@claw/shared-utilities/email` — the only subpath imported, so this module never pulls in that
 * package's NestJS-dependent root entrypoint) and the SAME `CONTACT_EMAIL_*` env vars
 * `AuthEmailAdapter.sendDeploymentNotification` reads for its own operator-mailbox email. This
 * is an operator notification, not a user-facing message, so — like that method — it is
 * deliberately plain English and not run through the i18n dictionaries (rule 20 scopes
 * user-facing frontend copy; the `CONTACT_EMAIL_TO` mailbox belongs to no user account).
 */
export class WatchdogAlertMailer implements WatchdogAlertMailerPort {
  private dashboardUrl(): string {
    return new URL(WATCHDOG_DASHBOARD_ALERTS_PATH, getPublicSiteUrl()).toString();
  }

  /** Returns false (and sends nothing) when email delivery is not configured. Never throws for
   *  that reason — a missing SMTP config must never crash the finding handler. */
  async sendImmediateAlert(alert: WatchdogAlertSummary): Promise<boolean> {
    logger.debug({ findingId: alert.findingId }, 'sendImmediateAlert: attempting');
    const config = getContactEmailConfig();
    if (config === null) {
      logger.warn(
        { findingId: alert.findingId },
        'sendImmediateAlert: email delivery not configured, skipping',
      );
      return false;
    }
    const rendered = renderImmediateAlertEmail(alert, this.dashboardUrl());
    await createSmtpEmailTransport(config.smtp).send({
      from: config.from,
      to: config.to,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    });
    logger.info({ findingId: alert.findingId }, 'sendImmediateAlert: sent');
    return true;
  }

  async sendDigest(alerts: readonly WatchdogAlertSummary[]): Promise<boolean> {
    logger.debug({ count: alerts.length }, 'sendDigest: attempting');
    if (alerts.length === 0) {
      return false;
    }
    const config = getContactEmailConfig();
    if (config === null) {
      logger.warn({ count: alerts.length }, 'sendDigest: email delivery not configured, skipping');
      return false;
    }
    const rendered = renderDigestEmail(alerts, this.dashboardUrl());
    await createSmtpEmailTransport(config.smtp).send({
      from: config.from,
      to: config.to,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    });
    logger.info({ count: alerts.length }, 'sendDigest: sent');
    return true;
  }
}
