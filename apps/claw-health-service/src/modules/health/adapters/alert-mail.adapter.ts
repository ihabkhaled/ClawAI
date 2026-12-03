import { Injectable } from '@nestjs/common';
import { createSmtpEmailTransport, type SmtpConfig } from '@claw/shared-utilities/email';

import { AppConfig } from '../../../app/config/app.config';
import { type AlertEnv } from '../../../app/config/app-config.types';
import { AlertMailResult } from '../enums/alert-mail-result.enum';
import { type AlertMail } from '../types/scanner-alert.types';

/**
 * Operator mail for the scanner alert (ADR-268), through the shared SMTP
 * transport and the existing `CONTACT_*` variables. Sent from this service so it
 * still goes out when auth-service is the thing that is also unwell.
 */
@Injectable()
export class AlertMailAdapter {
  async send(mail: AlertMail): Promise<AlertMailResult> {
    const env = AppConfig.get();
    const smtp = this.smtpFrom(env);
    if (smtp === null || !env.CONTACT_EMAIL_TO) {
      return AlertMailResult.UNCONFIGURED;
    }
    await createSmtpEmailTransport(smtp).send({
      from: env.CONTACT_EMAIL_FROM,
      to: env.CONTACT_EMAIL_TO,
      subject: mail.subject,
      text: mail.text,
      // Fixed copy and a timestamp only, so nothing needs escaping.
      html: `<pre>${mail.text}</pre>`,
    });
    return AlertMailResult.SENT;
  }

  private smtpFrom(env: AlertEnv): SmtpConfig | null {
    const { CONTACT_SMTP_HOST: host, CONTACT_SMTP_USER: user, CONTACT_SMTP_PASS: pass } = env;
    const enabled = env.CONTACT_EMAIL_ENABLED === 'true' && env.CONTACT_EMAIL_PROVIDER === 'smtp';
    if (!enabled || !host || !user || !pass) {
      return null;
    }
    const port = env.CONTACT_SMTP_PORT;
    // The transport derives implicit TLS from the port.
    return { host, port, secure: port === 465, user, pass };
  }
}
