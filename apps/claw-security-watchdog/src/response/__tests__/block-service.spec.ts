import { beforeEach, describe, expect, it } from 'vitest';

import { OwnPassActor } from '../../own-pass/own-pass.types';
import { BlockService } from '../block-service';
import { parseCrawlerRanges, type AddressRange } from '../protected-addresses';
import type { AccountUnblockRequest } from '../account-block.client';
import type { BlockRecord } from '../response.types';
import {
  ACCESS_LOG,
  ATTACKER,
  FakeAdminStore,
  FakeBlockStore,
  FakeSettingsStore,
  webEvent,
} from './support/fakes';

const HOUR = 3_600_000;

describe('BlockService', () => {
  let store: FakeBlockStore;
  let settings: FakeSettingsStore;
  let admins: FakeAdminStore;
  let published: string[][];
  let clock: number;
  let adminsKnown: boolean;
  let crawlers: AddressRange[] | null;
  let service: BlockService;
  let accountUnblocks: AccountUnblockRequest[];
  let authDown: boolean;
  let ownWork: ((event: { rawEvidence: Record<string, unknown> }) => boolean) | 'broken';

  const build = (): BlockService =>
    new BlockService({
      accessLogPaths: [ACCESS_LOG],
      store,
      settings,
      admins,
      adminsKnown: () => adminsKnown,
      crawlerRanges: async () => crawlers,
      ownAddresses: async () => new Set(['11.0.0.1']),
      publish: async (active: readonly BlockRecord[]) => {
        published.push(active.map((record) => record.address));
      },
      blockAccounts: async () => ({
        blockedUserIds: ['mallory'],
        accountIds: ['mallory', 'shared'],
        markedDevices: 3,
      }),
      unblockAccounts: async (request) => {
        if (authDown) throw new Error('auth-service down');
        accountUnblocks.push(request);
      },
      labelOwnWork: async (event) => {
        if (ownWork === 'broken') throw new Error('store down');
        return ownWork(event) ? OwnPassActor.Claude : null;
      },
      now: () => clock,
    });

  /** One confirmed attack from `source`, decided after the settle delay. */
  const attack = async (source = ATTACKER, evidence?: Record<string, unknown>): Promise<void> => {
    service.observe(webEvent({ source, ...(evidence === undefined ? {} : { evidence }) }));
    clock += 5_000;
    await service.tick();
  };

  beforeEach(() => {
    store = new FakeBlockStore();
    settings = new FakeSettingsStore();
    admins = new FakeAdminStore();
    published = [];
    clock = Date.parse('2026-12-11T12:00:00Z');
    adminsKnown = true;
    crawlers = parseCrawlerRanges('66.249.64.0/19 google;\n');
    ownWork = () => false;
    accountUnblocks = [];
    authDown = false;
    service = build();
  });

  const byHand = (address: string, requesterAddress = '11.0.0.9') =>
    service.blockByAdmin({ address, reason: 'seen scanning', userId: 'user-1', requesterAddress });

  it('blocks one address for 24 h when an admin asks, and hands it to the host helper', async () => {
    const result = await byHand(ATTACKER);
    expect(result.ok).toBe(true);
    expect(store.active()[0]).toMatchObject({
      address: ATTACKER,
      kind: 'manual-block',
      reason: 'by admin user-1: seen scanning',
    });
    expect(store.active()[0]?.expiresAt?.getTime()).toBe(clock + 24 * HOUR);
    expect(published.at(-1)).toEqual([ATTACKER]);
  });

  it.each([
    ['11.22.33.0/24', 'not-one-address'],
    ['example.com', 'not-one-address'],
    ['10.0.0.5', 'protected-network'],
    ['127.0.0.1', 'protected-network'],
    ['11.0.0.1', 'own-address'],
    ['66.249.64.1', 'search-crawler'],
  ])('refuses a hand block of %s', async (address, refusal) => {
    expect(await byHand(address)).toEqual({ ok: false, refusal });
    expect(store.records).toHaveLength(0);
  });

  it('cannot be tricked by the IPv6 spelling of an IPv4 address', async () => {
    expect(await byHand('::ffff:11.0.0.1')).toEqual({ ok: false, refusal: 'own-address' });
    expect(await byHand(`::ffff:${ATTACKER}`, ATTACKER)).toEqual({
      ok: false,
      refusal: 'own-request',
    });
    expect((await byHand(`::FFFF:${ATTACKER}`)).ok).toBe(true);
    expect(store.active()[0]?.address).toBe(ATTACKER);
  });

  it('never blocks the connection the admin is asking from', async () => {
    expect(await byHand(ATTACKER, ATTACKER)).toEqual({ ok: false, refusal: 'own-request' });
  });

  it('refuses when the safety checks cannot be made', async () => {
    adminsKnown = false;
    expect(await byHand(ATTACKER)).toEqual({ ok: false, refusal: 'admin-check-unavailable' });
    crawlers = null;
    expect(await byHand(ATTACKER)).toEqual({ ok: false, refusal: 'crawler-ranges-unavailable' });
    expect(store.records).toHaveLength(0);
  });

  it('refuses a second block, and allows a new one after an admin unblocked', async () => {
    const first = await byHand(ATTACKER);
    expect(await byHand(ATTACKER)).toEqual({ ok: false, refusal: 'already-blocked' });
    if (first.ok) await service.unblock(first.record.id, 'user-1');
    expect((await byHand(ATTACKER)).ok).toBe(true);
  });

  it('leaves our own work unblocked', async () => {
    ownWork = () => true;
    await attack();
    expect(store.records).toHaveLength(0);
  });

  it('blocks when one finding waiting on the address is not ours', async () => {
    ownWork = (event) => event.rawEvidence['kind'] !== 'probe-succeeded';
    service.observe(webEvent());
    service.observe(webEvent({ kind: 'probe-succeeded' }));
    clock += 5_000;
    await service.tick();
    expect(store.active()).toHaveLength(1);
  });

  it('blocks when the label cannot be read', async () => {
    ownWork = 'broken';
    await attack();
    expect(store.active()).toHaveLength(1);
  });

  it('blocks a confirmed attacker for 24 hours and hands the list to the host', async () => {
    await attack();
    const [block] = store.active();
    expect(block?.address).toBe(ATTACKER);
    expect(block?.kind).toBe('attack-served');
    expect(block?.reason).toContain('/.env');
    expect((block?.expiresAt?.getTime() ?? 0) - (block?.createdAt.getTime() ?? 0)).toBe(24 * HOUR);
    expect(published.at(-1)).toEqual([ATTACKER]);
  });

  it('waits before deciding, so the admin reader has seen the same lines', async () => {
    service.observe(webEvent());
    await service.tick();
    expect(store.active()).toHaveLength(0);
  });

  it('blocks an address once, however many findings follow', async () => {
    await attack();
    await attack();
    expect(store.records).toHaveLength(1);
  });

  it('does nothing while the switch is off', async () => {
    settings.value = { ...settings.value, enabled: false };
    await attack();
    expect(store.records).toHaveLength(0);
  });

  it.each([
    ['a private address', '10.0.0.9', 'protected-network'],
    ['loopback', '127.0.0.1', 'protected-network'],
    ['a docker network address', '172.18.0.4', 'protected-network'],
    ['this server', '11.0.0.1', 'own-address'],
    ['a verified search crawler', '66.249.66.1', 'search-crawler'],
  ])('never blocks %s, and records why', async (_name, source, reason) => {
    await attack(source);
    expect(store.active()).toHaveLength(0);
    expect(store.records[0]?.skipReason).toBe(reason);
  });

  it('never blocks an address an admin used in the last 7 days', async () => {
    admins.seen.set(ATTACKER, new Date(clock - 6 * 24 * HOUR));
    await attack();
    expect(store.records[0]?.skipReason).toBe('recent-admin');
  });

  it('blocks once the admin use is older than 7 days', async () => {
    admins.seen.set(ATTACKER, new Date(clock - 8 * 24 * HOUR));
    await attack();
    expect(store.active()).toHaveLength(1);
  });

  it('never blocks when the finding itself shows admin access', async () => {
    await attack(ATTACKER, { priorSuccess: { adminAccessAt: '2026-12-11T11:00:00Z' } });
    expect(store.records[0]?.skipReason).toBe('recent-admin');
  });

  it('blocks nothing while the admin addresses are unknown', async () => {
    adminsKnown = false;
    await attack();
    expect(store.records[0]?.skipReason).toBe('admin-check-unavailable');
  });

  it('blocks nothing when the admin lookup fails', async () => {
    admins.failing = true;
    await attack();
    expect(store.active()).toHaveLength(0);
  });

  it('blocks nothing without the crawler list', async () => {
    crawlers = null;
    await attack();
    expect(store.records[0]?.skipReason).toBe('crawler-ranges-unavailable');
  });

  it('writes the same refusal once an hour', async () => {
    await attack('10.0.0.9');
    await attack('10.0.0.9');
    expect(store.records).toHaveLength(1);
    clock += 2 * HOUR;
    await attack('10.0.0.9');
    expect(store.records).toHaveLength(2);
  });

  it('stops at 20 blocks an hour', async () => {
    for (let index = 1; index <= 25; index += 1) {
      service.observe(webEvent({ source: `11.22.0.${index}` }));
    }
    clock += 5_000;
    await service.tick();
    expect(store.active()).toHaveLength(20);
    expect(store.records.filter((r) => r.skipReason === 'hourly-cap')).toHaveLength(5);
  });

  it('stops at 100 active blocks', async () => {
    for (let index = 0; index < 101; index += 1) {
      if (index % 20 === 0) clock += HOUR + 1;
      await attack(`11.23.${Math.floor(index / 200)}.${(index % 200) + 1}`);
    }
    expect(store.active()).toHaveLength(100);
    expect(store.records.at(-1)?.skipReason).toBe('active-cap');
  });

  it('expires a block after 24 hours, also after a restart', async () => {
    await attack();
    clock += 24 * HOUR + 1;
    service = build();
    await service.tick();
    expect(store.records[0]?.status).toBe('expired');
    expect(published.at(-1)).toEqual([]);
  });

  it('an admin can unblock; who and when are kept and the address is left alone', async () => {
    await attack();
    const lifted = await service.unblock(store.active()[0]?.id ?? '', 'admin-7');
    expect(lifted?.status).toBe('lifted');
    expect(lifted?.endedByUserId).toBe('admin-7');
    expect(published.at(-1)).toEqual([]);
    await attack();
    expect(store.active()).toHaveLength(0);
    expect(store.records.at(-1)?.skipReason).toBe('unblocked-by-admin');
  });

  it('one unblock also frees the accounts and devices blocked with the address', async () => {
    await attack();
    const block = store.active()[0];
    await service.unblock(block?.id ?? '', 'admin-7');
    expect(accountUnblocks).toEqual([
      {
        ip: ATTACKER,
        blockedAt: block?.createdAt,
        actorUserId: 'admin-7',
        accountIds: ['mallory', 'shared'],
      },
    ]);
  });

  it('changes nothing when the accounts cannot be freed, so the admin can try again', async () => {
    await attack();
    const id = store.active()[0]?.id ?? '';
    authDown = true;
    await expect(service.unblock(id, 'admin-7')).rejects.toThrow('auth-service down');
    expect(store.active()).toHaveLength(1);
    authDown = false;
    expect((await service.unblock(id, 'admin-7'))?.status).toBe('lifted');
  });

  it('still frees the accounts after the address block ended, until their 7 days are over', async () => {
    await attack();
    const id = store.active()[0]?.id ?? '';
    clock += 25 * HOUR;
    await service.tick();
    expect(store.records[0]?.status).toBe('expired');
    expect((await service.unblock(id, 'admin-7'))?.status).toBe('lifted');
    expect(accountUnblocks).toHaveLength(1);
  });

  it('has nothing to undo once the account bans ended too', async () => {
    await attack();
    const id = store.active()[0]?.id ?? '';
    clock += 8 * 24 * HOUR;
    await service.tick();
    expect(await service.unblock(id, 'admin-7')).toBeNull();
    expect(accountUnblocks).toHaveLength(0);
  });

  it('undoes every block of that address, because an earlier one may hold the ban', async () => {
    await attack();
    clock += 25 * HOUR;
    await attack();
    expect(store.records.map((record) => record.status)).toEqual(['expired', 'active']);
    await service.unblock(store.active()[0]?.id ?? '', 'admin-7');
    expect(accountUnblocks).toHaveLength(2);
    expect(store.records.map((record) => record.status)).toEqual(['lifted', 'lifted']);
  });

  it('asks auth-service to find the accounts of a block recorded before they were listed', async () => {
    await attack();
    delete store.records[0]?.accountIds;
    await service.unblock(store.active()[0]?.id ?? '', 'admin-7');
    expect(accountUnblocks[0]?.accountIds).toBeNull();
  });

  it('touches no account when a hand-made block is undone', async () => {
    const made = await byHand(ATTACKER);
    if (made.ok) await service.unblock(made.record.id, 'admin-7');
    expect(accountUnblocks).toHaveLength(0);
  });

  it('says so when the list cannot be written, and recovers', async () => {
    let broken = true;
    const failing = new BlockService({
      accessLogPaths: [ACCESS_LOG],
      store,
      settings,
      admins,
      adminsKnown: () => true,
      crawlerRanges: async () => crawlers,
      ownAddresses: async () => new Set(),
      publish: async () => {
        if (broken) throw new Error('read-only file system');
      },
    });
    await failing.tick();
    expect(failing.isPublishFailing()).toBe(true);
    broken = false;
    await failing.tick();
    expect(failing.isPublishFailing()).toBe(false);
  });
});
