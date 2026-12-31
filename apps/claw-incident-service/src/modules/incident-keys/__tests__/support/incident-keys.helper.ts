import { generateKeyPairSync, sign } from 'node:crypto';

import type { IncidentKeyRow } from '../../types/incident-keys.types';
import { InstallationKeyStatus } from '../../../incidents/enums/incident-stored.enum';

export type TestKeyPair = { publicKey: string; sign: (text: string) => string };

/** A real Ed25519 pair made for one test run; nothing here is a stored key. */
export function makeKeyPair(): TestKeyPair {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const { x } = publicKey.export({ format: 'jwk' });
  if (x === undefined) throw new Error('no public key');
  return {
    publicKey: x,
    sign: (text) => sign(null, Buffer.from(text, 'utf8'), privateKey).toString('base64url'),
  };
}

export const INSTALLATION_ID = '3f0c8a52-6f0e-4d0a-9a53-2a4f7e0b1c11';

export function keyRow(change: Partial<IncidentKeyRow> = {}): IncidentKeyRow {
  return {
    id: 'ckeyaaaaaaaaaaaaaaaaaaaaa',
    userId: 'user-a',
    installationId: INSTALLATION_ID,
    publicKey: 'unused',
    status: InstallationKeyStatus.ACTIVE,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    graceEndsAt: null,
    revokedAt: null,
    ...change,
  };
}

/**
 * The installation_keys table in memory, with the queries IncidentKeyRepository makes. Transactions run one after
 * another, as the per-account lock makes them, and roll back on an error.
 */
export class FakeKeyTable {
  rows: IncidentKeyRow[] = [];
  audits: Array<Record<string, unknown>> = [];
  private queue: Promise<unknown> = Promise.resolve();
  private nextId = 0;

  readonly installationKey = {
    findFirst: async (query: {
      where: Partial<IncidentKeyRow>;
      orderBy?: { createdAt: 'asc' };
    }): Promise<IncidentKeyRow | null> =>
      this.rows.find((row) => FakeKeyTable.matches(row, query.where)) ?? null,
    findMany: async (query: { where: Partial<IncidentKeyRow> }): Promise<IncidentKeyRow[]> =>
      this.rows.filter((row) => FakeKeyTable.matches(row, query.where)),
    count: async (query: { where: Partial<IncidentKeyRow> }): Promise<number> =>
      this.rows.filter((row) => FakeKeyTable.matches(row, query.where)).length,
    create: async (query: { data: Partial<IncidentKeyRow> }): Promise<IncidentKeyRow> => {
      if (this.rows.some((row) => row.publicKey === query.data.publicKey)) {
        throw Object.assign(new Error('unique'), { sqlState: '23505' });
      }
      this.nextId += 1;
      const row = keyRow({
        createdAt: new Date(),
        ...query.data,
        id: `cnew${String(this.nextId).padStart(21, '0')}`,
      });
      this.rows.push(row);
      return row;
    },
    update: async (query: { where: { id: string }; data: Partial<IncidentKeyRow> }) => {
      this.rows = this.rows.map((row) =>
        row.id === query.where.id ? { ...row, ...query.data } : row,
      );
      return this.rows.find((row) => row.id === query.where.id) ?? null;
    },
    updateMany: async (query: {
      where: {
        userId: string;
        installationId: string;
        status: { in: string[] };
        OR: Array<Partial<IncidentKeyRow>>;
      };
      data: Partial<IncidentKeyRow>;
    }) => {
      const { userId, installationId, status, OR } = query.where;
      this.rows = this.rows.map((row) =>
        FakeKeyTable.matches(row, { userId, installationId }) &&
        status.in.includes(row.status) &&
        OR.some((one) => FakeKeyTable.matches(row, one))
          ? { ...row, ...query.data }
          : row,
      );
    },
    deleteMany: async (query: { where: { userId: string } }): Promise<{ count: number }> => {
      const before = this.rows.length;
      this.rows = this.rows.filter((row) => row.userId !== query.where.userId);
      return { count: before - this.rows.length };
    },
  };

  readonly $executeRaw = async (): Promise<number> => 1;

  readonly $transaction = async <T>(run: (client: FakeKeyTable) => Promise<T>): Promise<T> => {
    const result = this.queue.then(async () => {
      const saved = [...this.rows];
      const savedAudits = [...this.audits];
      try {
        return await run(this);
      } catch (error: unknown) {
        this.rows = saved;
        this.audits = savedAudits;
        throw error;
      }
    });
    this.queue = result.catch(() => undefined);
    return result;
  };

  private static matches(row: IncidentKeyRow, where: Partial<IncidentKeyRow>): boolean {
    const values = new Map<string, unknown>(Object.entries(row));
    return Object.entries(where).every(([key, value]) => values.get(key) === value);
  }
}
