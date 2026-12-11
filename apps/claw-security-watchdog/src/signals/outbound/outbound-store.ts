import {
  OUTBOUND_DESTINATIONS_COLLECTION,
  OUTBOUND_STATE_ID,
  SIGNAL_STATE_COLLECTION,
} from '../signals.constants';
import { getSignalsCollection } from '../signals-collections';
import type { AttackRequest } from './recent-attacks';

export interface OutboundDestination {
  _id: string;
  containerName: string;
  remoteAddress: string;
  remotePort: number;
  firstSeenAt: Date;
  /** The attack request seen shortly before, or null. */
  afterAttack: AttackRequest | null;
}

export interface OutboundStore {
  /** false until the first look, so what is already connected then is learned, not reported. */
  isLearned(): Promise<boolean>;
  markLearned(at: Date): Promise<void>;
  has(id: string): Promise<boolean>;
  add(destination: OutboundDestination): Promise<void>;
}

export class MongoOutboundStore implements OutboundStore {
  async isLearned(): Promise<boolean> {
    const state = await getSignalsCollection<{ _id: string }>(SIGNAL_STATE_COLLECTION);
    return (await state.countDocuments({ _id: OUTBOUND_STATE_ID })) > 0;
  }

  async markLearned(at: Date): Promise<void> {
    const state = await getSignalsCollection<{ _id: string; learnedAt?: Date }>(
      SIGNAL_STATE_COLLECTION,
    );
    await state.updateOne(
      { _id: OUTBOUND_STATE_ID },
      { $setOnInsert: { learnedAt: at } },
      { upsert: true },
    );
  }

  async has(id: string): Promise<boolean> {
    const destinations = await getSignalsCollection<OutboundDestination>(
      OUTBOUND_DESTINATIONS_COLLECTION,
    );
    return (await destinations.countDocuments({ _id: id })) > 0;
  }

  async add(destination: OutboundDestination): Promise<void> {
    const destinations = await getSignalsCollection<OutboundDestination>(
      OUTBOUND_DESTINATIONS_COLLECTION,
    );
    await destinations.replaceOne({ _id: destination._id }, destination, { upsert: true });
  }
}
