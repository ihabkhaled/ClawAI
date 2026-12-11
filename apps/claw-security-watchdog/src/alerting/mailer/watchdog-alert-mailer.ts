import { createSmtpEmailTransport } from '@claw/shared-utilities/email';
import { emailAdvice, type EmailAdvice } from '../../ai-alerts/email-advice';
import { openFor } from '../../notify/report-text';
import { logger } from '../../shared/logger';
import { getContactEmailConfig, getDashboardUrl } from '../config';
import {
  renderDigestEmail,
  renderImmediateAlertEmail,
  renderReportEmail,
  type RenderedWatchdogEmail,
} from '../utilities/alert-email-copy.utility';
import type { NotifyReport } from '../../notify/notify.types';
import type { WatchdogAlertSummary } from '../types/alerting.types';
import type { WatchdogAlertMailerPort } from '../types/ports.types';

/**
 * Sends the admin-facing emails: one immediate email per high-severity finding (and at most one
 * reminder), the digest of everything low-severity, and the weekly report. Reuses the exact SMTP transport
 * `claw-auth-service`'s `AuthEmailAdapter` uses (`createSmtpEmailTransport` from
 * `@claw/shared-utilities/email` — the only subpath imported, so this module never pulls in that
 * package's NestJS-dependent root entrypoint) and the SAME `CONTACT_EMAIL_*` env vars
 * `AuthEmailAdapter.sendDeploymentNotification` reads for its own operator-mailbox email. This
 * is an operator notification, not a user-facing message, so — like that method — it is
 * deliberately plain English and not run through the i18n dictionaries (rule 20 scopes
 * user-facing frontend copy; the `CONTACT_EMAIL_TO` mailbox belongs to no user account).
 */
export class WatchdogAlertMailer implements WatchdogAlertMailerPort {
  constructor(private readonly advice: Pick<EmailAdvice, 'read'> = emailAdvice) {}

  /** Every method returns false (and sends nothing) when email delivery is not configured. Never
   *  throws for that reason — a missing SMTP config must never crash the finding handler. */
  sendImmediateAlert(alert: WatchdogAlertSummary): Promise<boolean> {
    return this.send('alert', async () =>
      renderImmediateAlertEmail(
        alert,
        getDashboardUrl(),
        undefined,
        await this.advice.read(alert.id),
      ),
    );
  }

  sendReminder(alert: WatchdogAlertSummary): Promise<boolean> {
    return this.send('reminder', async () => {
      const open = openFor(alert, new Date());
      const rendered = renderImmediateAlertEmail(
        alert,
        getDashboardUrl(),
        `Still unacknowledged. This alert has been open for ${open}.`,
        await this.advice.read(alert.id),
      );
      return { ...rendered, subject: `Still unacknowledged after ${open}: ${rendered.subject}` };
    });
  }

  async sendDigest(alerts: readonly WatchdogAlertSummary[], lead?: string): Promise<boolean> {
    if (alerts.length === 0) {
      return false;
    }
    return this.send('digest', () => renderDigestEmail(alerts, getDashboardUrl(), lead));
  }

  sendReport(report: NotifyReport): Promise<boolean> {
    return this.send('report', () => renderReportEmail(report, getDashboardUrl()));
  }

  private async send(
    kind: string,
    render: () => RenderedWatchdogEmail | Promise<RenderedWatchdogEmail>,
  ): Promise<boolean> {
    const config = getContactEmailConfig();
    if (config === null) {
      logger.warn({ kind }, 'WatchdogAlertMailer: email delivery not configured, skipping');
      return false;
    }
    const rendered = await render();
    await createSmtpEmailTransport(config.smtp).send({
      from: config.from,
      to: config.to,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    });
    logger.info({ kind }, 'WatchdogAlertMailer: sent');
    return true;
  }
}
