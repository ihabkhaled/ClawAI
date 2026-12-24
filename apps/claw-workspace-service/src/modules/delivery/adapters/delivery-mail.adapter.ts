import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Locale } from '@claw/shared-types';
import { createSmtpEmailTransport, type SmtpConfig } from '@claw/shared-utilities/email';

import { DELIVERY_TRANSLATIONS } from '../delivery-translations';
import { DeliveryErrorCode } from '../enums/delivery-error-code.enum';
import type { DeliveryFile } from '../types/delivery.types';
import { deliveryError } from '../utilities/delivery-error.utility';
import { readDeliveryMailConfig } from '../utilities/delivery-mail-config.utility';
import { deliveryLocale, escapeHtml, platformNote } from '../utilities/delivery-text.utility';

/** Mails one file to one address. The caller scans the bytes and picks the user's own address. */
@Injectable()
export class DeliveryMailAdapter {
  private readonly logger = new Logger(DeliveryMailAdapter.name);

  assertAvailable(): void {
    this.requireConfig();
  }

  async send(to: string, language: string, file: DeliveryFile, timeoutMs: number): Promise<void> {
    const config = this.requireConfig();
    const locale = deliveryLocale(language);
    // eslint-disable-next-line security/detect-object-injection -- a value of the Locale enum
    const copy = DELIVERY_TRANSLATIONS[locale];
    const body = copy.emailBody.replace('{filename}', () => file.filename);
    const note = platformNote(language, file.provenance);
    const lines = note === null ? [body] : [body, note];
    const direction = locale === Locale.AR || locale === Locale.FA ? 'rtl' : 'ltr';
    const sending = createSmtpEmailTransport(config.smtp)
      .send({
        from: config.from,
        to,
        subject: copy.emailSubject.replace('{filename}', () => file.filename),
        text: lines.join('\n\n'),
        html: lines.map((line) => `<p dir="${direction}">${escapeHtml(line)}</p>`).join(''),
        attachments: [
          { filename: file.filename, content: file.content, contentType: file.mimeType },
        ],
      })
      .then(
        () => null,
        // The transport's error text can hold the address, so it is not logged.
        () => DeliveryErrorCode.SEND_FAILED,
      );
    const failure = await this.withinTime(sending, timeoutMs);
    if (failure === null) return;
    this.logger.warn(`delivery mail not confirmed by the SMTP server (${failure})`);
    throw deliveryError(
      failure,
      failure === DeliveryErrorCode.UNCERTAIN ? HttpStatus.GATEWAY_TIMEOUT : HttpStatus.BAD_GATEWAY,
    );
  }

  /** The transport cannot be stopped, so a late answer means "maybe sent", never "not sent". */
  private async withinTime(
    sending: Promise<DeliveryErrorCode | null>,
    timeoutMs: number,
  ): Promise<DeliveryErrorCode | null> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<DeliveryErrorCode>((resolve) => {
      timer = setTimeout(() => {
        resolve(DeliveryErrorCode.UNCERTAIN);
      }, timeoutMs);
    });
    try {
      return await Promise.race([sending, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  private requireConfig(): { smtp: SmtpConfig; from: string } {
    const config = readDeliveryMailConfig(process.env);
    if (config === null) {
      throw deliveryError(DeliveryErrorCode.EMAIL_UNAVAILABLE, HttpStatus.SERVICE_UNAVAILABLE);
    }
    return config;
  }
}
