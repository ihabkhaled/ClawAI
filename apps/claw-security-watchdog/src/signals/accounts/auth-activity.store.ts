import {
  AUTH_FEED_STATE_ID,
  SESSION_CHANGES_COLLECTION,
  SESSION_ORIGINS_COLLECTION,
  SIGNAL_STATE_COLLECTION,
  SIGN_INS_COLLECTION,
} from '../signals.constants';
import { getSignalsCollection } from '../signals-collections';
import type { AuthActivityEntry, AuthOrigin } from './auth-activity.types';
import type { SessionChange, SessionOriginStore } from './session-watch';

export interface AuthFeedState {
  cursor: number;
  lastSuccessAt: Date | null;
  lastFailureAt: Date | null;
  /** Why the last read failed; null after a good one. */
  error: string | null;
  gapReported: boolean;
}

export interface AuthFeedStore {
  readState(): Promise<AuthFeedState>;
  writeState(state: AuthFeedState): Promise<void>;
  addSignIns(entries: readonly AuthActivityEntry[]): Promise<void>;
}

export interface SignInDocument {
  _id: string;
  at: Date;
  accountKey: string;
  account: string;
  ok: boolean;
  ipAddress: string | null;
  countryCode: string | null;
}

export const EMPTY_FEED_STATE: AuthFeedState = {
  cursor: 0,
  lastSuccessAt: null,
  lastFailureAt: null,
  error: null,
  gapReported: false,
};

type StateDocument = AuthFeedState & { _id: string };

export class MongoAuthFeedStore implements AuthFeedStore {
  async readState(): Promise<AuthFeedState> {
    const collection = await getSignalsCollection<StateDocument>(SIGNAL_STATE_COLLECTION);
    const stored = await collection.findOne({ _id: AUTH_FEED_STATE_ID });
    return stored ?? EMPTY_FEED_STATE;
  }

  async writeState(state: AuthFeedState): Promise<void> {
    const collection = await getSignalsCollection<StateDocument>(SIGNAL_STATE_COLLECTION);
    await collection.replaceOne({ _id: AUTH_FEED_STATE_ID }, { ...state }, { upsert: true });
  }

  async addSignIns(entries: readonly AuthActivityEntry[]): Promise<void> {
    if (entries.length === 0) return;
    const collection = await getSignalsCollection<SignInDocument>(SIGN_INS_COLLECTION);
    // Keyed by time and number, so reading the same page again writes nothing twice.
    await collection.bulkWrite(
      entries.map((entry) => {
        const _id = `${entry.at}#${String(entry.seq)}`;
        const document: SignInDocument = {
          _id,
          at: new Date(entry.at),
          accountKey: entry.accountKey,
          account: entry.account,
          ok: entry.type === 'sign-in-ok',
          ipAddress: entry.ipAddress,
          countryCode: entry.countryCode,
        };
        return { replaceOne: { filter: { _id }, replacement: document, upsert: true } };
      }),
      { ordered: false },
    );
  }
}

interface SessionOriginDocument {
  _id: string;
  origin: AuthOrigin;
  seenAt: Date;
}

export class MongoSessionOriginStore implements SessionOriginStore {
  async load(sessionId: string): Promise<AuthOrigin | null> {
    const collection = await getSignalsCollection<SessionOriginDocument>(
      SESSION_ORIGINS_COLLECTION,
    );
    return (await collection.findOne({ _id: sessionId }))?.origin ?? null;
  }

  async save(sessionId: string, origin: AuthOrigin, at: Date): Promise<void> {
    const collection = await getSignalsCollection<SessionOriginDocument>(
      SESSION_ORIGINS_COLLECTION,
    );
    await collection.replaceOne({ _id: sessionId }, { origin, seenAt: at }, { upsert: true });
  }

  async addChange(change: SessionChange): Promise<void> {
    const collection = await getSignalsCollection<SessionChange>(SESSION_CHANGES_COLLECTION);
    await collection.insertOne({ ...change });
  }
}
