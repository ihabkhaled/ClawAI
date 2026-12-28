/**
 * Records a pass as accepted, exactly once.
 *
 * The unique index on `nonce` is the replay defence: two submissions of one token race to
 * insert, one wins and the other gets a duplicate-key error. Nothing is read before the write,
 * so there is no window between checking and storing.
 */
import type { Collection } from 'mongodb';
import { getDatabase } from '../shared/mongo-client';
import { canonicalAddress, parseAddress } from '../ip-intel/ip-address';
import type { AcceptOwnPassResult, StoredPass, AcceptedPassStore } from './own-pass-store.types';
import { verifyOwnPass } from './own-pass';
import { type OwnPassPayload, OwnPassRejectionReason } from './own-pass.types';

/** This module's one collection, kept beside its only user. */
export const OWN_PASSES_COLLECTION = 'watchdog_own_passes';

type StoredPassDocument = StoredPass & { _id: string };

async function passes(): Promise<Collection<StoredPassDocument>> {
  return (await getDatabase()).collection<StoredPassDocument>(OWN_PASSES_COLLECTION);
}

/** True when the driver rejected the write because the nonce is already stored. */
function isDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  return (error as { code?: unknown }).code === 11_000;
}

/** A stored document, without the Mongo `_id`. */
function toStoredPass({ _id, ...accepted }: StoredPassDocument): StoredPass {
  return accepted;
}

export class MongoAcceptedPassStore implements AcceptedPassStore {
  /** Idempotent: safe to call on every start. */
  async ensureIndexes(): Promise<void> {
    const collection = await passes();
    // One document per nonce, so a second submission of one token cannot win.
    await collection.createIndex({ nonce: 1 }, { unique: true, name: 'one_accept_per_nonce' });
    await collection.createIndex({ acceptedAt: -1 });
    await collection.createIndex({ expiresAt: 1 });
  }

  async isNonceUsed(nonce: string): Promise<boolean> {
    const found = await (await passes()).countDocuments({ nonce }, { limit: 1 });
    return found > 0;
  }

  /** Rejects with a duplicate-key error when the nonce is taken; callers read that as a replay. */
  async insert(accepted: StoredPass): Promise<void> {
    await (await passes()).insertOne({ ...accepted, _id: accepted.nonce });
  }

  async activeAt(timeMs: number): Promise<StoredPass[]> {
    const documents = await (
      await passes()
    )
      .find({ issuedAt: { $lte: timeMs }, expiresAt: { $gte: timeMs } })
      .sort({ issuedAt: 1 })
      .toArray();
    return documents.map(toStoredPass);
  }

  async recentNonces(limit: number): Promise<string[]> {
    // Bounded by the caller: an unbounded list would be a memory sink.
    const safeLimit = Number.isFinite(limit) ? Math.min(Math.max(Math.trunc(limit), 0), 1_000) : 0;
    if (safeLimit === 0) return [];
    const documents = await (
      await passes()
    )
      .find({}, { projection: { _id: 0, nonce: 1 } })
      .sort({ acceptedAt: -1 })
      .limit(safeLimit)
      .toArray();
    return documents.map((document) => document.nonce);
  }
}

/** Reason-only failure, so every early return names exactly one cause. */
function reject(reason: OwnPassRejectionReason): AcceptOwnPassResult {
  return { ok: false, reason };
}

/**
 * Verifies a token, then records it as accepted.
 *
 * The address is checked first: an address the watchdog cannot read cannot be compared with
 * later events, so the pass is refused before any signature work. Returns `{ ok: true, pass }`
 * or `{ ok: false, reason }`; only a broken store throws. A duplicate-key rejection is a
 * replay, which is the same answer a second submission gets.
 */
export async function acceptOwnPass(input: {
  token: string;
  fromAddress: string;
  publicKeys: Parameters<typeof verifyOwnPass>[0]['publicKeys'];
  nowMs: number;
  store: AcceptedPassStore;
}): Promise<AcceptOwnPassResult> {
  if (parseAddress(input.fromAddress) === null) return reject(OwnPassRejectionReason.Malformed);
  const fromAddress = canonicalAddress(input.fromAddress);

  const verification = verifyOwnPass({
    token: input.token,
    publicKeys: input.publicKeys,
    nowMs: input.nowMs,
    // Verification cannot await, so the store lookup happens in the insert itself:
    // the insert's duplicate-key rejection is what actually decides a replay.
    isNonceUsed: () => false,
  });
  if (!verification.ok) return reject(verification.reason);

  const pass: OwnPassPayload = verification.pass;
  const accepted: StoredPass = {
    nonce: pass.nonce,
    actor: pass.actor,
    scopes: pass.scopes,
    issuedAt: pass.issuedAt,
    expiresAt: pass.expiresAt,
    fromAddress,
    acceptedAt: input.nowMs,
  };

  try {
    await input.store.insert(accepted);
  } catch (error) {
    if (isDuplicateKeyError(error)) return reject(OwnPassRejectionReason.Replayed);
    throw error;
  }

  // Nothing here logs the token: it is a bearer credential until it expires.
  return { ok: true, pass };
}
