import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, type QueryFilter } from 'mongoose';

import { AuditLog } from '../../audits/schemas/audit-log.schema';
import { UsageLedger } from '../../audits/schemas/usage-ledger.schema';
import { FeedbackTicket } from '../../feedback/schemas/feedback-ticket.schema';
import { AUDIT_USER_REFERENCE_KEYS } from '../constants/account-deletion.constants';
import type { AuditRowSnapshot } from '../types/account-deletion.types';
import { buildAuditRowUpdate } from '../utilities/audit-row-scrub.utility';

/**
 * Every filter is built from the user id in the event. Each method handles one bounded batch and
 * returns how many documents it found, so the caller repeats until a batch comes back short. Every
 * change removes the document from its own filter, so a second run finds nothing.
 */
@Injectable()
export class AccountDeletionRepository {
  constructor(
    @InjectModel(AuditLog.name) private readonly auditLogModel: Model<AuditLog>,
    @InjectModel(UsageLedger.name) private readonly usageLedgerModel: Model<UsageLedger>,
    @InjectModel(FeedbackTicket.name) private readonly ticketModel: Model<FeedbackTicket>,
  ) {}

  /** Deletes a batch of the user's own feedback tickets. Returns how many were removed. */
  async deleteFeedbackBatch(userId: string, take: number): Promise<number> {
    const rows = await this.ticketModel.find({ userId }).select({ _id: 1 }).limit(take).lean();
    if (rows.length === 0) return 0;
    const result = await this.ticketModel.deleteMany({
      _id: { $in: rows.map((row) => row._id) },
      userId,
    });
    return result.deletedCount;
  }

  /**
   * Other people's tickets that carry the deleted user as a staff actor (history entries and last
   * actor): the id becomes the placeholder and the email is cleared. Returns how many tickets matched.
   */
  async anonymiseStaffFeedbackBatch(
    userId: string,
    placeholder: string,
    take: number,
  ): Promise<number> {
    const rows = await this.ticketModel
      .find({ $or: [{ 'history.actorId': userId }, { lastActorId: userId }] })
      .select({ _id: 1 })
      .limit(take)
      .lean();
    if (rows.length === 0) return 0;
    const ids = rows.map((row) => row._id);
    await this.ticketModel.updateMany(
      { _id: { $in: ids }, 'history.actorId': userId },
      { $set: { 'history.$[entry].actorId': placeholder, 'history.$[entry].actorEmail': '' } },
      { arrayFilters: [{ 'entry.actorId': userId }] },
    );
    await this.ticketModel.updateMany(
      { _id: { $in: ids }, lastActorId: userId },
      { $set: { lastActorId: placeholder } },
    );
    return rows.length;
  }

  /**
   * Audit rows the user acted in (id, address and identifying details removed) or that name the user
   * as the target (id replaced). Action, severity and time are kept. Returns how many rows matched.
   */
  async anonymiseAuditBatch(userId: string, placeholder: string, take: number): Promise<number> {
    const mentions: QueryFilter<AuditLog>[] = [
      { userId },
      { entityId: userId },
      ...AUDIT_USER_REFERENCE_KEYS.map((key): QueryFilter<AuditLog> => ({
        [`details.${key}`]: userId,
      })),
    ];
    const rows = await this.auditLogModel
      .find({ $or: mentions })
      .select({ _id: 1, userId: 1, entityId: 1, ipAddress: 1, details: 1 })
      .limit(take)
      .lean();
    if (rows.length === 0) return 0;
    const operations = rows.flatMap((row) => {
      const snapshot: AuditRowSnapshot = {
        _id: row._id,
        userId: row.userId,
        entityId: row.entityId,
        ipAddress: row.ipAddress,
        details: row.details,
      };
      const update = buildAuditRowUpdate(snapshot, userId, placeholder);
      return update === null ? [] : [{ updateOne: { filter: { _id: row._id }, update } }];
    });
    if (operations.length > 0) await this.auditLogModel.bulkWrite(operations);
    return rows.length;
  }

  /**
   * Usage ledger rows: the amounts, resource, action, context and time are kept (cost and usage
   * totals), the user id becomes the placeholder and the thread and message pointers go.
   */
  async anonymiseUsageBatch(userId: string, placeholder: string, take: number): Promise<number> {
    const rows = await this.usageLedgerModel.find({ userId }).select({ _id: 1 }).limit(take).lean();
    if (rows.length === 0) return 0;
    await this.usageLedgerModel.updateMany(
      { _id: { $in: rows.map((row) => row._id) }, userId },
      {
        $set: { userId: placeholder },
        $unset: { 'metadata.messageId': '', 'metadata.threadId': '' },
      },
    );
    return rows.length;
  }
}
