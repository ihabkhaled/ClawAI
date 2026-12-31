// The sitemap and RSS feeds leave out a blocked owner, and the owner client refuses when auth gives no answer.
import { ServiceUnavailableException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ShareOwnerClient } from '../../clients/share-owner.client';
import { PublicChatShareService } from '../public-chat-share.service';

// The outbound guard allows only hosts a *_URL variable names, and CI sets some; name the fake one too.
vi.hoisted(() => {
  process.env['AUTH_SERVICE_URL'] = 'http://auth.test';
});

const row = (id: string, ownerUserId: string) => ({
  id,
  ownerUserId,
  publicShareId: id,
  contentLocale: 'en',
  title: id,
  description: null,
  publishedAt: new Date(0),
  updatedAt: new Date(0),
});

const service = (owners: unknown) =>
  new PublicChatShareService(
    { listIndexable: async () => [row('a', 'ok'), row('b', 'blocked')] } as never,
    {} as never,
    {} as never,
    owners as never,
  );

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({ AUTH_SERVICE_URL: 'http://auth.test', INTER_SERVICE_AUTH_TOKEN: 't' }),
  },
}));

afterEach(() => vi.unstubAllGlobals());

describe('public chat shares and their owner', () => {
  const owners = { blockedAmong: async () => new Set(['blocked']) };

  it('lists no blocked owner in the sitemap or the RSS feed, and keeps the cursor', async () => {
    const page = await service(owners).listSitemapEntries('en' as never, 2);
    expect(page.items.map((item) => item.publicShareId)).toEqual(['a']);
    expect(page.nextCursor).not.toBeNull();
    const rss = await service(owners).listRssEntries('en' as never, 2);
    expect(rss.map((item) => item.publicShareId)).toEqual(['a']);
  });

  it('asks in batches of 200 without repeats', async () => {
    const sizes: number[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      sizes.push((JSON.parse(init.body) as { ids: string[] }).ids.length);
      return new Response(JSON.stringify({ blocked: [] }), {
        headers: { 'content-type': 'application/json' },
      });
    });
    const ids = Array.from({ length: 450 }, (_, at) => `u${String(at)}`);
    await new ShareOwnerClient().blockedAmong([...ids, ...ids]);
    expect(sizes).toEqual([200, 200, 50]);
  });

  it.each([
    ['an error status', () => new Response('{}', { status: 500 })],
    [
      'a wrong shape',
      () => new Response('{"nope":1}', { headers: { 'content-type': 'application/json' } }),
    ],
  ])('refuses on %s', async (_name, answer) => {
    vi.stubGlobal('fetch', async () => answer());
    await expect(new ShareOwnerClient().blockedAmong(['u'])).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
