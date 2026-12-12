import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model } from 'mongoose';

import { ServerLog } from '../../server-logs/schemas/server-log.schema';

@Injectable()
export class AccountDeletionRepository {
  constructor(@InjectModel(ServerLog.name) private readonly serverLogModel: Model<ServerLog>) {}

  /**
   * Strips the user id from one batch of server log lines. The lines stay: they are operational
   * records (what happened, when, where), only the link to the person goes. Every change removes
   * the document from its own filter, so a second run finds nothing. Returns how many lines the
   * batch found; a short batch means done.
   */
  async stripUserIdBatch(userId: string, take: number): Promise<number> {
    const rows = await this.serverLogModel.find({ userId }).select({ _id: 1 }).limit(take).lean();
    if (rows.length === 0) return 0;
    await this.serverLogModel.updateMany(
      { _id: { $in: rows.map((row) => row._id) }, userId },
      { $unset: { userId: '' } },
    );
    return rows.length;
  }
}
