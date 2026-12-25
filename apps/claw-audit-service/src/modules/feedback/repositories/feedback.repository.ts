import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, type QueryFilter } from 'mongoose';
import { FeedbackStatus } from '@claw/shared-types';
import { FeedbackSource } from '../../../common/enums';
import { FeedbackTicket, type FeedbackTicketDocument } from '../schemas/feedback-ticket.schema';
import { FeedbackCounter } from '../schemas/feedback-counter.schema';
import {
  FEEDBACK_ADMIN_SEARCH_FIELDS,
  FEEDBACK_REGEX_SPECIALS_PATTERN,
  FEEDBACK_TICKET_NUMBER_PATTERN,
} from '../constants/feedback-sanitizer.constants';
import {
  LEGACY_SYSTEM_REPORTER_EMAIL,
  SYSTEM_REPORTER_EMAIL,
  SYSTEM_REPORTER_NAME,
} from '../constants/system-ticket.constants';
import type {
  FeedbackListParams,
  FeedbackPaginatedTickets,
  FeedbackStatusPatch,
} from '../types/feedback.types';
import { FEEDBACK_TICKET_NUMBER_PAD, FEEDBACK_TICKET_PREFIX } from '@claw/shared-constants';

@Injectable()
export class FeedbackRepository {
  constructor(
    @InjectModel(FeedbackTicket.name) private readonly ticketModel: Model<FeedbackTicket>,
    @InjectModel(FeedbackCounter.name) private readonly counterModel: Model<FeedbackCounter>,
  ) {}

  async nextTicketNumber(): Promise<string> {
    const counter = await this.counterModel
      .findOneAndUpdate({ _id: 'feedback' }, { $inc: { seq: 1 } }, { upsert: true, new: true })
      .exec();
    return `${FEEDBACK_TICKET_PREFIX}-${(counter?.seq ?? 1).toString().padStart(FEEDBACK_TICKET_NUMBER_PAD, '0')}`;
  }

  async create(doc: Partial<FeedbackTicket>): Promise<FeedbackTicketDocument> {
    return new this.ticketModel(doc).save();
  }
  async findByExternalKey(externalKey: string): Promise<FeedbackTicketDocument | null> {
    return this.ticketModel.findOne({ externalKey }).exec();
  }
  async findById(id: string): Promise<FeedbackTicketDocument | null> {
    return this.ticketModel.findById(id).exec();
  }
  async findByIdForUser(id: string, userId: string): Promise<FeedbackTicketDocument | null> {
    return this.ticketModel.findOne({ _id: id, userId }).exec();
  }
  async findByTicketNumber(ticketNumber: string): Promise<FeedbackTicketDocument | null> {
    return this.ticketModel.findOne({ ticketNumber }).exec();
  }

  async findPaginated(
    p: FeedbackListParams,
  ): Promise<FeedbackPaginatedTickets<FeedbackTicketDocument>> {
    // userId MUST be part of the query, never a post-fetch comparison. It was
    // accepted as a parameter and then dropped here, so `GET /feedback/mine`
    // returned every user's tickets — an IDOR that the ownership check on the
    // single-ticket route did not cover.
    // A ticket number is looked up exactly, not through the text index. Mongo
    // tokenises `FDB-000003` on the hyphen, so `FDB` matched every ticket and
    // searching for one number returned the whole table.
    const search = p.search?.trim();
    const ticketNumberSearch =
      search !== undefined && FEEDBACK_TICKET_NUMBER_PATTERN.test(search)
        ? search.toUpperCase()
        : undefined;

    const filter: QueryFilter<FeedbackTicket> = {
      ...(p.userId && { userId: p.userId }),
      ...(p.source && { source: p.source }),
      // The admin "All" tab means everything still in play: archived tickets
      // show only under their own filter.
      ...(p.isAdminList && { status: { $ne: FeedbackStatus.ARCHIVED } }),
      ...(p.status && { status: p.status }),
      ...(p.type && { type: p.type }),
      ...this.searchClause(ticketNumberSearch, search, p.isAdminList === true),
    };
    const [items, total] = await Promise.all([
      this.ticketModel
        .find(filter)
        .select('-searchText')
        .sort({ [p.sortBy ?? 'createdAt']: p.sortDir === 'asc' ? 1 : -1 })
        .skip((p.page - 1) * p.limit)
        .limit(p.limit)
        .exec(),
      this.ticketModel.countDocuments(filter).exec(),
    ]);
    return { items, total, page: p.page, limit: p.limit };
  }

  private searchClause(
    ticketNumber: string | undefined,
    search: string | undefined,
    isAdminList: boolean,
  ): Record<string, unknown> {
    if (ticketNumber !== undefined) {
      return { ticketNumber };
    }
    if (!search) {
      return {};
    }
    if (!isAdminList) {
      return { $text: { $search: search } };
    }
    // Escaped, so the input is only ever a literal substring.
    const literal = search.replace(FEEDBACK_REGEX_SPECIALS_PATTERN, String.raw`\$&`);
    return {
      $or: FEEDBACK_ADMIN_SEARCH_FIELDS.map((field) => ({
        [field]: { $regex: literal, $options: 'i' },
      })),
    };
  }

  async countsByStatus(): Promise<Record<string, number>> {
    const res = await this.ticketModel
      .aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }])
      .exec();
    return res.reduce<Record<string, number>>((acc, c) => ({ ...acc, [c._id]: c.count }), {});
  }

  /**
   * Idempotent backfill for tickets written before `source` existed. Every one
   * of them was submitted by a signed-in user, so they become AUTHENTICATED;
   * no name was ever stored, so reporterName is set to null rather than guessed.
   * Returns how many documents got a `source` (0 on every run after the first).
   */
  async backfillSource(): Promise<number> {
    const result = await this.ticketModel
      .updateMany(
        { source: { $exists: false } },
        { $set: { source: FeedbackSource.AUTHENTICATED } },
      )
      .exec();
    await this.ticketModel
      .updateMany({ reporterName: { $exists: false } }, { $set: { reporterName: null } })
      .exec();
    return result.modifiedCount;
  }

  /**
   * Gives every platform-raised ticket the system account's address. Only rows
   * the platform created are matched, so a person's ticket keeps their identity.
   * Idempotent. `timestamps: false` keeps the "updated" column truthful.
   */
  async adoptSystemReporter(): Promise<number> {
    const raisedByPlatform = {
      $or: [{ source: FeedbackSource.SYSTEM }, { externalKey: { $type: 'string' as const } }],
    };
    const result = await this.ticketModel
      .updateMany(
        { ...raisedByPlatform, reporterEmail: { $ne: SYSTEM_REPORTER_EMAIL } },
        { $set: { reporterEmail: SYSTEM_REPORTER_EMAIL, reporterName: SYSTEM_REPORTER_NAME } },
        { timestamps: false },
      )
      .exec();
    await this.ticketModel
      .updateMany(
        { 'history.actorEmail': LEGACY_SYSTEM_REPORTER_EMAIL },
        { $set: { 'history.$[entry].actorEmail': SYSTEM_REPORTER_EMAIL } },
        { arrayFilters: [{ 'entry.actorEmail': LEGACY_SYSTEM_REPORTER_EMAIL }], timestamps: false },
      )
      .exec();
    return result.modifiedCount;
  }

  async applyStatusChange(
    id: string,
    patch: FeedbackStatusPatch,
  ): Promise<FeedbackTicketDocument | null> {
    return this.ticketModel
      .findByIdAndUpdate(id, { $set: patch.set, $push: { history: patch.history } }, { new: true })
      .exec();
  }
}
