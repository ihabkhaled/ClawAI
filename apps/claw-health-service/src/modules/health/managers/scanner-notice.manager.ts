import { Injectable, Logger } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { AlertMailAdapter } from '../adapters/alert-mail.adapter';
import { AlertStateAdapter } from '../adapters/alert-state.adapter';
import { AlertMailResult } from '../enums/alert-mail-result.enum';
import { IncidentClaim } from '../enums/incident-claim.enum';
import { ScannerNotice } from '../enums/scanner-notice.enum';
import { type ScannerNoticeInput } from '../types/scanner-alert.types';
import { buildScannerMail } from '../utilities/scanner-alert.utility';

/**
 * Delivers one notice exactly once per incident (ADR-268). `true` = settled, do
 * not ask again; `false` = not delivered, try again later.
 */
@Injectable()
export class ScannerNoticeManager {
  private readonly logger = new Logger(ScannerNoticeManager.name);

  constructor(
    private readonly mail: AlertMailAdapter,
    private readonly store: AlertStateAdapter,
  ) {}

  async deliver(input: ScannerNoticeInput): Promise<boolean> {
    return input.notice === ScannerNotice.DOWN ? this.open(input) : this.close(input);
  }

  private async open(input: ScannerNoticeInput): Promise<boolean> {
    const { row } = input.target;
    const since = new Date(input.downSinceMs ?? input.nowMs).toISOString();
    const claim = await this.store.claim(row, since);
    if (claim === IncidentClaim.ALREADY_SENT) {
      return true;
    }
    if (claim === IncidentClaim.PENDING) {
      return false;
    }
    this.logger.error(`scanner alert: ${row} down since ${since}`);
    const sent = await this.send(input, since);
    if (sent) {
      await this.store.confirm(row, since);
    } else {
      await this.store.clear(row);
    }
    return sent;
  }

  private async close(input: ScannerNoticeInput): Promise<boolean> {
    const { row } = input.target;
    const stored = await this.store.read(row);
    if (!stored.available && !input.sentDownHere) {
      return false;
    }
    if (stored.available && stored.since === null) {
      return true;
    }
    this.logger.log(`scanner alert: ${row} recovered`);
    const since = stored.since ?? new Date(input.downSinceMs ?? input.nowMs).toISOString();
    const sent = await this.send(input, since);
    if (sent) {
      await this.store.clear(row);
    }
    return sent;
  }

  private async send(input: ScannerNoticeInput, since: string): Promise<boolean> {
    const mail = buildScannerMail(
      input.target,
      input.notice,
      since,
      // A recovery is mailed after a stable wait, so the outage ended when the up run began.
      input.notice === ScannerNotice.RECOVERED ? (input.upSinceMs ?? input.nowMs) : input.nowMs,
      AppConfig.get().PUBLIC_SITE_URL,
    );
    try {
      const result = await this.mail.send(mail);
      if (result === AlertMailResult.UNCONFIGURED) {
        this.logger.error('scanner alert NOT mailed: operator mail is not configured (CONTACT_*)');
        return false;
      }
      return true;
    } catch (error: unknown) {
      // The code only: an SMTP error message can carry the recipient or the server's reply.
      const { code } = error as { code?: string };
      this.logger.error(`scanner alert NOT mailed: send failed (${code ?? 'UNKNOWN'})`);
      return false;
    }
  }
}
