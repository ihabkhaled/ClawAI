import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ScheduledCommandStatus } from '../../../common/enums/scheduled-command-status.enum';
import type { ScheduledCommand, ScheduledCommandCreateInput } from '../../../generated/prisma';

@Injectable()
export class ScheduledCommandRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: ScheduledCommandCreateInput): Promise<ScheduledCommand> {
    return this.prisma.orm.public.ScheduledCommand.create(data);
  }

  async findDueForUser(now: Date, limit: number): Promise<ScheduledCommand[]> {
    return this.prisma.orm.public.ScheduledCommand.where({ status: ScheduledCommandStatus.ENABLED })
      .where((command) => command.nextRunAt.lte(now))
      .orderBy((command) => command.nextRunAt.asc())
      .limit(limit)
      .all();
  }

  /** Unscoped by owner: only the webhook receiver uses it, and it verifies a signature first. */
  async findById(id: string): Promise<ScheduledCommand | null> {
    return this.prisma.orm.public.ScheduledCommand.where({ id }).first();
  }

  async setWebhookEnabled(id: string, enabled: boolean): Promise<ScheduledCommand> {
    return this.prisma.orm.public.ScheduledCommand.where({ id })
      .updateFirst({ webhookEnabled: enabled })
      .then((row) => requireRow(row, 'ScheduledCommand'));
  }

  /** The owner's opt-in for a webhook-fired run to receive the routine's secrets. */
  async setWebhookSecretsEnabled(id: string, enabled: boolean): Promise<ScheduledCommand> {
    return this.prisma.orm.public.ScheduledCommand.where({ id })
      .updateFirst({ webhookSecretsEnabled: enabled })
      .then((row) => requireRow(row, 'ScheduledCommand'));
  }

  /** Retires the current webhook secret: the next one derives from the new version. */
  async rotateWebhookSecret(id: string): Promise<ScheduledCommand> {
    return this.prisma.orm.public.ScheduledCommand.where({ id })
      .updateFirst((command, { fns }) => ({
        webhookSecretVersion: fns.add(command.webhookSecretVersion, 1),
      }))
      .then((row) => requireRow(row, 'ScheduledCommand'));
  }

  async findByIdForUser(id: string, userId: string): Promise<ScheduledCommand | null> {
    const row = await this.prisma.orm.public.ScheduledCommand.where({ id }).first();
    return row?.userId !== userId ? null : row;
  }

  async listByUser(userId: string): Promise<ScheduledCommand[]> {
    return this.prisma.orm.public.ScheduledCommand.where({ userId })
      .orderBy([(command) => command.status.asc(), (command) => command.nextRunAt.asc()])
      .all();
  }

  async markRun(id: string, lastCommandId: string, nextRunAt: Date): Promise<ScheduledCommand> {
    return this.prisma.orm.public.ScheduledCommand.where({ id })
      .updateFirst({ lastRunAt: new Date(), lastCommandId, nextRunAt })
      .then((row) => requireRow(row, 'ScheduledCommand'));
  }

  async setStatus(id: string, status: ScheduledCommandStatus): Promise<ScheduledCommand> {
    return this.prisma.orm.public.ScheduledCommand.where({ id })
      .updateFirst({ status })
      .then((row) => requireRow(row, 'ScheduledCommand'));
  }

  async deleteById(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.ScheduledCommand.where({ id }).deleteFirst(),
      'ScheduledCommand',
    );
  }
}
