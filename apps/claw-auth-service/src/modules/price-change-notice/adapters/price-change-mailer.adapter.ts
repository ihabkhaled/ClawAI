import { Injectable } from '@nestjs/common';
import {
  createSmtpEmailTransport,
  isSmtpReachable,
  type SmtpConfig,
} from '@claw/shared-utilities/email';

import { AppConfig } from '../../../app/config/app.config';
import type { RenderedPriceChangeEmail } from '../types/price-change-notice.types';

/** The SMTP edge of this module; the same settings as every other auth email. */
@Injectable()
export class PriceChangeMailer {
  isAvailable(): boolean {
    return this.smtp() !== null;
  }

  /** Asked before a notice is claimed, so an outage of the mail server uses up nobody's attempts. */
  async isReachable(): Promise<boolean> {
    const smtp = this.smtp();
    return smtp !== null && isSmtpReachable(smtp);
  }

  siteUrl(): string {
    return AppConfig.get().PUBLIC_SITE_URL;
  }

  async send(to: string, email: RenderedPriceChangeEmail): Promise<void> {
    const smtp = this.smtp();
    if (smtp === null) {
      throw new Error('email delivery is unavailable');
    }
    await createSmtpEmailTransport(smtp).send({
      from: AppConfig.get().CONTACT_EMAIL_FROM,
      to,
      subject: email.subject,
      text: email.text,
      html: email.html,
    });
  }

  private smtp(): SmtpConfig | null {
    const config = AppConfig.get();
    if (
      config.CONTACT_EMAIL_ENABLED !== 'true' ||
      config.CONTACT_EMAIL_PROVIDER !== 'smtp' ||
      !config.CONTACT_SMTP_HOST ||
      !config.CONTACT_SMTP_USER ||
      !config.CONTACT_SMTP_PASS
    ) {
      return null;
    }
    return {
      host: config.CONTACT_SMTP_HOST,
      port: config.CONTACT_SMTP_PORT,
      secure: config.CONTACT_SMTP_SECURE === 'true',
      user: config.CONTACT_SMTP_USER,
      pass: config.CONTACT_SMTP_PASS,
    };
  }
}
