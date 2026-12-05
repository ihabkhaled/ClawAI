import type { WatchdogAlertSummary } from '../../types/alerting.types';
import type { WatchdogAlertMailerPort } from '../../types/ports.types';

/** In-memory fake mailer: records every call instead of touching SMTP. */
export class FakeAlertMailer implements WatchdogAlertMailerPort {
  readonly immediateSends: WatchdogAlertSummary[] = [];
  readonly digestSends: (readonly WatchdogAlertSummary[])[] = [];
  failNextImmediateSend = false;
  failNextDigestSend = false;

  async sendImmediateAlert(alert: WatchdogAlertSummary): Promise<boolean> {
    if (this.failNextImmediateSend) {
      this.failNextImmediateSend = false;
      throw new Error('simulated SMTP failure');
    }
    this.immediateSends.push(alert);
    return true;
  }

  async sendDigest(alerts: readonly WatchdogAlertSummary[]): Promise<boolean> {
    if (this.failNextDigestSend) {
      this.failNextDigestSend = false;
      throw new Error('simulated SMTP failure');
    }
    this.digestSends.push(alerts);
    return true;
  }
}
