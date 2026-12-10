import { OAuthOwnerKind } from '../../../common/enums/oauth-owner-kind.enum';
import {
  type OAuthClientConfig,
  type OAuthOwner,
  type OAuthStateRecord,
  type SealedTokenSet,
  type StoredOAuthCredential,
} from '../types/oauth.types';

export const USER = 'user-1';
export const INSTALL_ID = '3f2b8f0e-9d3c-4c52-8c52-5d8f1b3a9a10';
export const SERVER_ID = '7a1c2d3e-4b5f-4a6b-8c7d-9e0f1a2b3c4d';
export const ACCESS = 'access-SENTINEL-token-1';
export const REFRESH = 'refresh-SENTINEL-token-1';

export const CONFIG: OAuthClientConfig = {
  authorizeUrl: 'https://login.vendor.example.com/authorize',
  tokenUrl: 'https://login.vendor.example.com/token',
  clientId: 'client-abc',
  scopes: ['read', 'write'],
};

export const INSTALL_OWNER: OAuthOwner = {
  kind: OAuthOwnerKind.INSTALL,
  userId: USER,
  id: INSTALL_ID,
};

export const SERVER_OWNER: OAuthOwner = {
  kind: OAuthOwnerKind.SERVER,
  userId: USER,
  id: SERVER_ID,
};

export const keyOf = (owner: OAuthOwner): string => `${owner.kind}:${owner.userId}:${owner.id}`;

/** The credential table in memory, with the same conditional-update behaviour as the real one. */
export class MemoryCredentials {
  readonly rows = new Map<string, StoredOAuthCredential & { lockedUntil: Date | null }>();

  find(owner: OAuthOwner): Promise<StoredOAuthCredential | null> {
    const row = this.rows.get(keyOf(owner));
    return Promise.resolve(
      row === undefined
        ? null
        : {
            ciphertext: row.ciphertext,
            refreshCiphertext: row.refreshCiphertext,
            expiresAt: row.expiresAt,
          },
    );
  }

  save(owner: OAuthOwner, tokens: SealedTokenSet): Promise<void> {
    this.rows.set(keyOf(owner), { ...tokens, lockedUntil: null });
    return Promise.resolve();
  }

  claimRefresh(owner: OAuthOwner, observed: string, now: Date, until: Date): Promise<boolean> {
    const row = this.rows.get(keyOf(owner));
    if (row?.ciphertext !== observed) return Promise.resolve(false);
    if (row.lockedUntil !== null && row.lockedUntil > now) return Promise.resolve(false);
    row.lockedUntil = until;
    return Promise.resolve(true);
  }

  saveRefreshed(owner: OAuthOwner, observed: string, tokens: SealedTokenSet): Promise<boolean> {
    if (this.rows.get(keyOf(owner))?.ciphertext !== observed) return Promise.resolve(false);
    this.rows.set(keyOf(owner), { ...tokens, lockedUntil: null });
    return Promise.resolve(true);
  }

  releaseRefresh(owner: OAuthOwner, observed: string): Promise<void> {
    const row = this.rows.get(keyOf(owner));
    if (row?.ciphertext === observed) row.lockedUntil = null;
    return Promise.resolve();
  }

  deleteUnchanged(owner: OAuthOwner, observed: string): Promise<void> {
    if (this.rows.get(keyOf(owner))?.ciphertext === observed) this.rows.delete(keyOf(owner));
    return Promise.resolve();
  }
}

export class MemoryStates {
  readonly rows = new Map<string, OAuthStateRecord>();

  replaceFor(owner: OAuthOwner, record: OAuthStateRecord): Promise<void> {
    for (const [key, row] of this.rows) {
      const same = (row.installId ?? row.serverId) === owner.id && row.userId === owner.userId;
      if (same) this.rows.delete(key);
    }
    this.rows.set(record.stateHash, record);
    return Promise.resolve();
  }

  find(stateHash: string): Promise<OAuthStateRecord | null> {
    return Promise.resolve(this.rows.get(stateHash) ?? null);
  }

  consume(stateHash: string): Promise<boolean> {
    return Promise.resolve(this.rows.delete(stateHash));
  }
}
