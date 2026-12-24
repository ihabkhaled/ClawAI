import { type OAuthTokenAuthMethod } from '../../../common/enums/oauth-token-auth-method.enum';
import {
  type OAuthAppRecord,
  type OAuthAppSaveResult,
  type OAuthAppWrite,
} from '../types/oauth-app.types';

/** A made-up secret that cannot be mistaken for a real one, and is easy to search for in any output. */
export const APP_SECRET = 'fixture-app-secret-NOT-REAL-0001';
export const ADMIN = 'admin-1';

/** The app table in memory: same slug-per-app rule, same keep/replace/clear secret rules as the real one. */
export class MemoryApps {
  readonly rows = new Map<string, OAuthAppRecord & { keyVersion: number }>();
  private nextId = 1;

  list(): Promise<OAuthAppRecord[]> {
    return Promise.resolve([...this.rows.values()]);
  }

  findByName(name: string): Promise<OAuthAppRecord | null> {
    return Promise.resolve(this.rows.get(name) ?? null);
  }

  findBySlug(slug: string): Promise<(OAuthAppRecord & { keyVersion: number }) | null> {
    return Promise.resolve([...this.rows.values()].find((row) => row.slugs.includes(slug)) ?? null);
  }

  boundSlugs(): Promise<string[]> {
    return Promise.resolve([...this.rows.values()].flatMap((row) => row.slugs).sort());
  }

  save(write: OAuthAppWrite): Promise<OAuthAppSaveResult> {
    const taken = write.slugs.find((slug) =>
      [...this.rows.values()].some((row) => row.name !== write.name && row.slugs.includes(slug)),
    );
    if (taken !== undefined) return Promise.resolve({ kind: 'SLUG_TAKEN', slug: taken });
    const existing = this.rows.get(write.name);
    const record = {
      id: existing?.id ?? `app-${String(this.nextId++)}`,
      name: write.name,
      clientId: write.clientId,
      secretCiphertext:
        write.secretCiphertext === undefined
          ? (existing?.secretCiphertext ?? null)
          : write.secretCiphertext,
      keyVersion: write.keyVersion,
      tokenAuthMethod: write.tokenAuthMethod as OAuthTokenAuthMethod,
      scopeSeparator: write.scopeSeparator,
      extraAuthorizeParams: write.extraAuthorizeParams,
      usePkce: write.usePkce,
      authorizeUrl: write.authorizeUrl,
      tokenUrl: write.tokenUrl,
      revocationUrl: write.revocationUrl,
      slugs: write.slugs,
      updatedAt: new Date('2026-12-23T12:00:00.000Z'),
    };
    this.rows.set(write.name, record);
    return Promise.resolve({ kind: 'SAVED', record, created: existing === undefined });
  }

  deleteByName(name: string): Promise<boolean> {
    return Promise.resolve(this.rows.delete(name));
  }
}
