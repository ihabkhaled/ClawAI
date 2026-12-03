import { HttpStatus } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { type Mock, vi } from 'vitest';
import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { MEMORY_SERVICE_BODY_LIMIT } from '../../../common/constants/content-limits.constants';
import { BusinessException } from '../../../common/errors';
import { ContextPacksRepository } from '../../context-packs/repositories/context-packs.repository';
import { ContextPacksService } from '../../context-packs/services/context-packs.service';
import { ContextPackPortableController } from '../controllers/context-pack-portable.controller';
import { CONTEXT_PACK_IMPORT_MAX_ITEMS } from '../constants/context-pack-portable.constants';
import { ContextPackPortableService } from '../services/context-pack-portable.service';

/**
 * Abuse tests for `POST /context-packs/import` and the export ownership check,
 * driven through the real controller routes, body parser and exception filter
 * (rule 69). The pack service and repository are spies, so every write and
 * every event-publishing call is counted.
 */
describe('context pack import (abuse and bounds)', () => {
  const userId = 'user-1';
  let app: NestExpressApplication;
  let baseUrl: string;
  let createContextPack: Mock;
  let addItem: Mock;
  let findById: Mock;

  beforeEach(async () => {
    createContextPack = vi.fn().mockResolvedValue({ id: 'pack-new' });
    addItem = vi.fn().mockResolvedValue({ id: 'item' });
    findById = vi.fn();
    const moduleRef = await Test.createTestingModule({
      controllers: [ContextPackPortableController],
      providers: [
        ContextPackPortableService,
        { provide: ContextPacksService, useValue: { createContextPack, addItem } },
        { provide: ContextPacksRepository, useValue: { findById } },
        { provide: APP_FILTER, useClass: GlobalExceptionFilter },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.useBodyParser('json', { limit: MEMORY_SERVICE_BODY_LIMIT });
    app.use((req: { user?: unknown }, _res: unknown, next: () => void) => {
      req.user = { id: userId, email: 'a@b', role: 'USER' };
      next();
    });
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterEach(async () => {
    await app.close();
  });

  async function post(body: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
    const response = await fetch(`${baseUrl}/context-packs/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: response.status, json: (await response.json()) as Record<string, unknown> };
  }

  const item = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    itemType: 'TEXT',
    content: 'hello',
    ...extra,
  });
  const pack = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    name: 'My pack',
    items: [item()],
    ...extra,
  });

  it('imports a pack exported by this service (null fields, extra fields)', async () => {
    const exported = {
      version: 3,
      name: 'Exported',
      description: null,
      tags: ['a'],
      scope: 'USER',
      visibility: 'PRIVATE',
      items: [
        {
          itemType: 'URL',
          content: null,
          url: 'https://example.com/x',
          sortOrder: 1,
          pinned: false,
          tokenCountEstimate: 0,
        },
        { itemType: 'MARKDOWN', content: '# hi', url: null, sortOrder: 2, pinned: true },
      ],
    };
    const { status, json } = await post(exported);
    expect(status).toBe(HttpStatus.CREATED);
    expect(json).toMatchObject({
      packId: 'pack-new',
      insertedItems: 2,
      skippedItems: 0,
      errors: [],
    });
    expect(createContextPack).toHaveBeenCalledWith(userId, {
      name: 'Exported',
      description: undefined,
      tags: ['a'],
    });
    expect(addItem).toHaveBeenCalledTimes(2);
  });

  it('accepts exactly the item cap and refuses one more with 400 and no write', async () => {
    const atCap = Array.from({ length: CONTEXT_PACK_IMPORT_MAX_ITEMS }, () => item());
    const ok = await post(pack({ items: atCap }));
    expect(ok.status).toBe(HttpStatus.CREATED);
    expect(addItem).toHaveBeenCalledTimes(CONTEXT_PACK_IMPORT_MAX_ITEMS);

    createContextPack.mockClear();
    addItem.mockClear();
    const over = await post(pack({ items: [...atCap, item()] }));
    expect(over.status).toBe(HttpStatus.BAD_REQUEST);
    expect(createContextPack).not.toHaveBeenCalled();
    expect(addItem).not.toHaveBeenCalled();
  });

  it('refuses thousands of tiny items with 400 and no write, event or embedding call', async () => {
    const items = Array.from({ length: 20_000 }, () => item({ content: 'a' }));
    const { status } = await post(pack({ items }));
    expect(status).toBe(HttpStatus.BAD_REQUEST);
    expect(createContextPack).not.toHaveBeenCalled();
    expect(addItem).not.toHaveBeenCalled();
  });

  it.each([
    ['no name', pack({ name: undefined })],
    ['an empty name', pack({ name: '' })],
    ['a name of 256 characters', pack({ name: 'n'.repeat(256) })],
    ['a numeric name', pack({ name: 5 })],
    ['a description over 1000 characters', pack({ description: 'd'.repeat(1001) })],
    ['more than 20 tags', pack({ tags: Array.from({ length: 21 }, () => 't') })],
    ['a tag of 65 characters', pack({ tags: ['t'.repeat(65)] })],
    ['an empty tag', pack({ tags: [''] })],
    ['tags that are a string', pack({ tags: 'a,b' })],
    ['no items', pack({ items: undefined })],
    ['items that are a string', pack({ items: 'x' })],
    ['items that are an object', pack({ items: { 0: item() } })],
    ['items that are null', pack({ items: null })],
    ['a null item', pack({ items: [null] })],
    ['an array as an item', pack({ items: [[1]] })],
    ['an item over the content limit', pack({ items: [item({ content: 'x'.repeat(250_001) })] })],
    ['a numeric item content', pack({ items: [item({ content: 7 })] })],
    ['an item url that is not a url', pack({ items: [item({ url: 'not a url' })] })],
    [
      'an item url over 2048 characters',
      pack({ items: [item({ url: `https://a.io/${'x'.repeat(2100)}` })] }),
    ],
    ['an unknown item type', pack({ items: [item({ itemType: 'EVIL' })] })],
    ['a negative sort order', pack({ items: [item({ sortOrder: -1 })] })],
    ['a sort order over 10000', pack({ items: [item({ sortOrder: 1_000_000 })] })],
    ['a text sort order', pack({ items: [item({ sortOrder: 'a' })] })],
    ['a non-boolean pinned', pack({ items: [item({ pinned: 'yes' })] })],
    [
      'deeply nested items',
      { name: 'x', items: JSON.parse(`${'['.repeat(2000)}${']'.repeat(2000)}`) },
    ],
    ['a body that is an array', []],
    ['a body that is not JSON', '{"name":'],
  ])('answers 400, never 500, for %s', async (_name, body) => {
    const { status } = await post(body as never);
    expect(status).toBe(HttpStatus.BAD_REQUEST);
    expect(createContextPack).not.toHaveBeenCalled();
    expect(addItem).not.toHaveBeenCalled();
  });

  it('names the failing field in the standard validation error', async () => {
    const { status, json } = await post(pack({ items: [item(), item({ content: 5 })] }));
    expect(status).toBe(HttpStatus.BAD_REQUEST);
    expect(json['message']).toBe('Validation failed');
    expect(Object.keys(json['errors'] as Record<string, string[]>)).toContain('items.1.content');
  });

  it('answers 413 for a body over the transport limit, not 500', async () => {
    const { status } = await post(
      pack({ items: [item({ content: 'x'.repeat(5 * 1024 * 1024) })] }),
    );
    expect(status).toBe(HttpStatus.PAYLOAD_TOO_LARGE);
  });

  it('ignores a pack id or user id in the body: it always writes into a new pack of the caller', async () => {
    await post(pack({ packId: 'victim-pack', id: 'victim-pack', userId: 'victim' }));
    expect(createContextPack).toHaveBeenCalledTimes(1);
    expect(createContextPack.mock.calls[0]?.[0]).toBe(userId);
    expect(addItem).toHaveBeenCalledWith('pack-new', userId, expect.any(Object));
  });

  it('passes only the importable item fields on', async () => {
    await post(
      pack({
        items: [
          item({
            fileId: 'someone-elses-file',
            memoryRefId: 'm-1',
            isEnabled: false,
            tokenCountEstimate: 1,
            sortOrder: 4,
            pinned: true,
          }),
        ],
      }),
    );
    const dto = addItem.mock.calls[0]?.[2] as Record<string, unknown>;
    expect(dto).toEqual({
      itemType: 'TEXT',
      content: 'hello',
      url: undefined,
      sortOrder: 4,
      pinned: true,
    });
  });

  it('counts a failing item, keeps going and never returns the failure message', async () => {
    addItem
      .mockResolvedValueOnce({ id: 'i1' })
      .mockRejectedValueOnce(new Error('relation "x" does not exist password=hunter2'))
      .mockResolvedValueOnce({ id: 'i3' });
    const { status, json } = await post(pack({ items: [item(), item(), item()] }));
    expect(status).toBe(HttpStatus.CREATED);
    expect(json).toMatchObject({
      insertedItems: 2,
      skippedItems: 1,
      errors: ['item 1: create_failed'],
    });
    expect(JSON.stringify(json)).not.toContain('hunter2');
  });

  it('a replay makes a second pack, and the plan limit stops it before any item is written', async () => {
    await post(pack());
    createContextPack.mockRejectedValueOnce(
      new BusinessException(
        'Context pack limit exceeded',
        'PLAN_CONTEXT_PACK_LIMIT_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
      ),
    );
    addItem.mockClear();
    const second = await post(pack());
    expect(second.status).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(addItem).not.toHaveBeenCalled();
  });

  it("refuses to export another user's pack with 403", async () => {
    findById.mockResolvedValue({ id: 'p1', userId: 'someone-else', ownerUserId: 'someone-else' });
    const response = await fetch(`${baseUrl}/context-packs/p1/export`);
    expect(response.status).toBe(HttpStatus.FORBIDDEN);
    expect(await response.text()).not.toContain('items');
  });
});
