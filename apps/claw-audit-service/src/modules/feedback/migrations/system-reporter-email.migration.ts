import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { FeedbackRepository } from '../repositories/feedback.repository';

/**
 * Migration `20261225-feedback-system-reporter` for `feedback_tickets`: tickets
 * the platform raised carried `system@claw.local`; they now read
 * `system@claw-ai.co`. No account and no mail is involved - the address is a
 * label on the ticket. Idempotent, so safe on every start and replica; a
 * failure is logged and retried on the next boot.
 */
@Injectable()
export class SystemReporterEmailMigration implements OnApplicationBootstrap {
  private readonly logger = new Logger(SystemReporterEmailMigration.name);

  constructor(private readonly repository: FeedbackRepository) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      const touched = await this.repository.adoptSystemReporter();
      if (touched > 0) {
        this.logger.log(`system reporter migration: ${String(touched)} ticket(s) updated`);
      }
    } catch (error: unknown) {
      this.logger.error(
        `system reporter migration failed: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }
}
