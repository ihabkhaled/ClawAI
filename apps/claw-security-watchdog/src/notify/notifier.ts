import { getDashboardUrl, getWebhookConfig } from '../alerting/config';
import { WatchdogAlertMailer } from '../alerting/mailer/watchdog-alert-mailer';
import { logger } from '../shared/logger';
import { postWebhook } from './webhook-client';
import { alertPayload, digestPayload, reportPayload } from './webhook-payload';
import type { WatchdogAlertSummary } from '../alerting/types/alerting.types';
import type { WatchdogAlertMailerPort } from '../alerting/types/ports.types';
import type { NotifyReport } from './notify.types';

export type EmailChannel = Pick<
  WatchdogAlertMailer,
  'sendImmediateAlert' | 'sendReminder' | 'sendDigest' | 'sendReport'
>;

/**
 * Every message goes to email and to the webhook, whichever are configured. A send resolves true only
 * when at least one of them really delivered, false when neither is configured, and throws when every
 * attempt failed, so an alert is never marked as sent when nothing left.
 */
export class WatchdogNotifier implements WatchdogAlertMailerPort {
  constructor(
    private readonly email: EmailChannel = new WatchdogAlertMailer(),
    private readonly post: typeof postWebhook = postWebhook,
  ) {}

  sendImmediateAlert(alert: WatchdogAlertSummary): Promise<boolean> {
    return this.deliver(this.email.sendImmediateAlert(alert), () =>
      alertPayload('alert', alert, getDashboardUrl()),
    );
  }

  sendReminder(alert: WatchdogAlertSummary): Promise<boolean> {
    return this.deliver(this.email.sendReminder(alert), () =>
      alertPayload('reminder', alert, getDashboardUrl()),
    );
  }

  async sendDigest(alerts: readonly WatchdogAlertSummary[], lead?: string): Promise<boolean> {
    if (alerts.length === 0) return false;
    return this.deliver(this.email.sendDigest(alerts, lead), () =>
      digestPayload(alerts, lead, getDashboardUrl()),
    );
  }

  sendReport(report: NotifyReport): Promise<boolean> {
    return this.deliver(this.email.sendReport(report), () =>
      reportPayload(report, getDashboardUrl()),
    );
  }

  private async deliver(
    email: Promise<boolean>,
    payload: () => Record<string, unknown>,
  ): Promise<boolean> {
    const results = await Promise.allSettled([email, this.sendWebhook(payload)]);
    const failures = results.flatMap((result) =>
      result.status === 'rejected' ? [result.reason as Error] : [],
    );
    for (const failure of failures) {
      logger.error({ error: failure.message }, 'WatchdogNotifier: a channel failed to send');
    }
    if (results.some((result) => result.status === 'fulfilled' && result.value)) return true;
    const [first] = failures;
    if (first !== undefined) throw first;
    return false;
  }

  private async sendWebhook(payload: () => Record<string, unknown>): Promise<boolean> {
    const config = getWebhookConfig();
    if (config === null) return false;
    await this.post(config, JSON.stringify(payload()));
    return true;
  }
}
