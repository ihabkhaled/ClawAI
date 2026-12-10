import type { NotifyReport } from '../../../notify/notify.types';
import type { WatchdogAlertSummary } from '../../types/alerting.types';
import type { WatchdogAlertMailerPort } from '../../types/ports.types';

/** In-memory fake mailer: records every call instead of touching SMTP. */
export class FakeAlertMailer implements WatchdogAlertMailerPort {
  readonly immediateSends: WatchdogAlertSummary[] = [];
  readonly digestSends: (readonly WatchdogAlertSummary[])[] = [];
  failNextImmediateSend = false;
  failNextDigestSend = false;
  /** Mirrors the real mailer returning false when email is not configured. */
  emailDisabled = false;

  async sendImmediateAlert(alert: WatchdogAlertSummary): Promise<boolean> {
    if (this.failNextImmediateSend) {
      this.failNextImmediateSend = false;
      throw new Error('simulated SMTP failure');
    }
    if (this.emailDisabled) {
      return false;
    }
    this.immediateSends.push(alert);
    return true;
  }

  readonly reportSends: NotifyReport[] = [];

  async sendReport(report: NotifyReport): Promise<boolean> {
    if (this.emailDisabled) {
      return false;
    }
    this.reportSends.push(report);
    return true;
  }

  async sendDigest(alerts: readonly WatchdogAlertSummary[]): Promise<boolean> {
    if (this.failNextDigestSend) {
      this.failNextDigestSend = false;
      throw new Error('simulated SMTP failure');
    }
    if (this.emailDisabled) {
      return false;
    }
    this.digestSends.push(alerts);
    return true;
  }
}
