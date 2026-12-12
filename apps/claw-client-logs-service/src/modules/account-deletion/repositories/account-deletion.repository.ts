import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model } from 'mongoose';

import { ClientLog } from '../../client-logs/schemas/client-log.schema';
import type { ClientLogBatchResult } from '../types/account-deletion.types';

@Injectable()
export class AccountDeletionRepository {
  constructor(@InjectModel(ClientLog.name) private readonly clientLogModel: Model<ClientLog>) {}

  /**
   * Removes one batch of the user's client logs. The signed-out logs of the same browser sessions
   * (no user id on them, the page failed before sign-in) go first, so that a retry after a failure
   * still finds the session ids on the user's own rows. Logs of the same session that carry another
   * user id are never touched. Returns how many user logs were found; a short batch means done.
   */
  async deleteClientLogBatch(userId: string, take: number): Promise<ClientLogBatchResult> {
    const rows = await this.clientLogModel
      .find({ userId })
      .select({ _id: 1, sessionId: 1 })
      .limit(take)
      .lean();
    if (rows.length === 0) return { userLogs: 0, sessionLogs: 0 };

    const sessionIds = [
      ...new Set(
        rows
          .map((row) => row.sessionId)
          .filter((sessionId): sessionId is string => sessionId !== undefined && sessionId !== ''),
      ),
    ];
    let sessionLogs = 0;
    if (sessionIds.length > 0) {
      const anonymous = await this.clientLogModel.deleteMany({
        sessionId: { $in: sessionIds },
        userId: null,
      });
      sessionLogs = anonymous.deletedCount;
    }
    await this.clientLogModel.deleteMany({ _id: { $in: rows.map((row) => row._id) }, userId });
    return { userLogs: rows.length, sessionLogs };
  }
}
