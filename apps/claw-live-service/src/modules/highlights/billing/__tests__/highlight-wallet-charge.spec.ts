// Owner decision 2026-11-30: a user sees what really left their wallet for a job, never the amount
// reserved against their approval. auth's ledger is the only source; live names the job's own
// request ids. Only the network is faked.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HighlightAuthDebitClient } from '../clients/highlight-auth-debit.client';
import { HighlightWalletChargeService } from '../services/highlight-wallet-charge.service';
import { HighlightSpendRepository } from '../repositories/highlight-spend.repository';
import { FakeHighlightMoneyDb } from './helpers/fake-highlight-money-db.helper';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({ AUTH_SERVICE_URL: 'http://auth.test', INTER_SERVICE_AUTH_TOKEN: 'token' }),
  },
}));

const CREATED = new Date('2026-11-30T10:00:00.000Z');

let db: FakeHighlightMoneyDb;
let service: HighlightWalletChargeService;
let sent: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }>;
let answer: () => Response;

function reservation(jobId: string, kind: string, key: string): void {
  db.reservations.insert({ jobId, userId: 'user1', kind, reservationKey: key, activeKey: null });
}

beforeEach(() => {
  db = new FakeHighlightMoneyDb();
  sent = [];
  answer = () => Response.json({ items: [{ key: 'job1', debitedMicroUsd: 1234 }] });
  vi.stubGlobal(
    'fetch',
    async (url: string, init: { body: string; headers: Record<string, string> }) => {
      sent.push({
        url,
        headers: init.headers,
        body: JSON.parse(init.body) as Record<string, unknown>,
      });
      return answer();
    },
  );
  service = new HighlightWalletChargeService(
    new HighlightSpendRepository(db.asPrisma()),
    new HighlightAuthDebitClient(),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const jobs = (...ids: string[]) => ids.map((id) => ({ id, createdAt: CREATED }));

describe('what a job took from the wallet', () => {
  it("asks auth for the job's own hold ids, a pick's repair included, and returns the total", async () => {
    reservation('job1', 'FIXED', 'hl:job1:analysis:0-600000');
    reservation('job1', 'MODEL', 'hlm:job1:model:0:batch:0:0');

    const charges = await service.chargesFor('user1', jobs('job1'));

    expect(charges.get('job1')).toBe(1234);
    expect(sent[0]?.url).toBe('http://auth.test/api/v1/internal/credit/job-debits');
    expect(sent[0]?.headers['authorization']).toBe('Service token');
    expect(sent[0]?.body).toMatchObject({
      userId: 'user1',
      groups: [
        {
          key: 'job1',
          requestIds: [
            'hl:job1:analysis:0-600000',
            'hlm:job1:model:0:batch:0:0',
            'hlm:job1:model:0:batch:0:0:repair',
          ],
        },
      ],
    });
    // A little before the job, so a clock difference between the services hides nothing.
    expect(Date.parse(String(sent[0]?.body['since']))).toBeLessThan(CREATED.getTime());
  });

  it('is zero, with no question asked, for a job that never held anything (a Free job)', async () => {
    const charges = await service.chargesFor('user1', jobs('job1'));

    expect(charges.get('job1')).toBe(0);
    expect(sent).toHaveLength(0);
  });

  it('asks once for a whole page', async () => {
    reservation('job1', 'FIXED', 'hl:job1:analysis:0-600000');
    reservation('job2', 'FIXED', 'hl:rendition9:1');
    answer = () =>
      Response.json({
        items: [
          { key: 'job1', debitedMicroUsd: 5 },
          { key: 'job2', debitedMicroUsd: 0 },
        ],
      });

    const charges = await service.chargesFor('user1', jobs('job1', 'job2', 'job3'));

    expect([...charges]).toEqual([
      ['job1', 5],
      ['job2', 0],
      ['job3', 0],
    ]);
    expect(sent).toHaveLength(1);
  });

  it.each([
    ['auth refuses', () => new Response('{}', { status: 500 })],
    ['the answer is unreadable', () => Response.json({ items: [{ key: 'job1' }] })],
    ['the job is missing from the answer', () => Response.json({ items: [] })],
    ['a negative total', () => Response.json({ items: [{ key: 'job1', debitedMicroUsd: -1 }] })],
  ])('says unknown, never a guess, when %s', async (_label, broken) => {
    reservation('job1', 'FIXED', 'hl:job1:analysis:0-600000');
    answer = broken;

    const charges = await service.chargesFor('user1', jobs('job1'));

    expect(charges.get('job1')).toBeNull();
  });

  it('says unknown when auth cannot be reached', async () => {
    reservation('job1', 'FIXED', 'hl:job1:analysis:0-600000');
    answer = () => {
      throw new Error('down');
    };

    await expect(service.chargesFor('user1', jobs('job1'))).resolves.toEqual(
      new Map([['job1', null]]),
    );
  });
});
