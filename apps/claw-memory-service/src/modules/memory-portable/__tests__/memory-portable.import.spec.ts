import { HttpStatus } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { type Mock, vi } from 'vitest';
import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { MEMORY_SERVICE_BODY_LIMIT } from '../../../common/constants/content-limits.constants';
import { BusinessException } from '../../../common/errors';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { MemoryRepository } from '../../memory/repositories/memory.repository';
import { MemoryService } from '../../memory/services/memory.service';
import { MemoryPortableController } from '../controllers/memory-portable.controller';
import { MemoryPortableService } from '../services/memory-portable.service';
import {
  MEMORY_IMPORT_MAX_LINES,
  MEMORY_IMPORT_NDJSON_MAX_CHARS,
} from '../constants/memory-portable.constants';

/**
 * Abuse tests for `POST /memories-portable/import`, driven through the real
 * controller route, body parser and exception filter (rule 69). Only the
 * memory create is replaced by a spy, so every DB round trip is counted.
 */
describe('POST /memories-portable/import (abuse and bounds)', () => {
  const userId = 'user-1';
  let app: NestExpressApplication;
  let baseUrl: string;
  let createMemory: Mock;
  let existsByExactContent: Mock;

  beforeEach(async () => {
    createMemory = vi.fn().mockResolvedValue({ id: 'm1' });
    existsByExactContent = vi.fn().mockResolvedValue(false);
    const moduleRef = await Test.createTestingModule({
      controllers: [MemoryPortableController],
      providers: [
        MemoryPortableService,
        { provide: MemoryService, useValue: { createMemory } },
        { provide: MemoryRepository, useValue: { existsByExactContent } },
        { provide: PrismaService, useValue: {} },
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
    const response = await fetch(`${baseUrl}/memories-portable/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: response.status, json: (await response.json()) as Record<string, unknown> };
  }

  const CRLF = String.fromCharCode(13, 10);
  const CR = String.fromCharCode(13);
  const row = (content: string, extra: Record<string, unknown> = {}): string =>
    JSON.stringify({ type: 'FACT', content, ...extra });

  it('imports a normal file and reports the counts', async () => {
    const ndjson = [row('one'), row('two', { tags: ['a'], category: 'work', pinned: true })].join(
      '\n',
    );
    const { status, json } = await post({ ndjson });
    expect(status).toBe(HttpStatus.CREATED);
    expect(json).toMatchObject({ inserted: 2, skipped: 0, failed: 0, errors: [] });
    expect(createMemory).toHaveBeenCalledTimes(2);
  });

  it('does not re-import the redaction marker an export writes', async () => {
    const exported = JSON.stringify({
      type: 'preference',
      content: '[REDACTED]',
      scope: 'USER',
      scopeRef: null,
      tags: [],
      category: null,
      priority: 5,
      sensitivity: 'REDACTED',
      pinned: false,
      source: 'USER_MANUAL',
      createdAt: new Date().toISOString(),
    });
    const { status, json } = await post({ ndjson: exported });
    expect(status).toBe(HttpStatus.CREATED);
    // The export masks a redacted row's text as the marker; storing the marker as a new memory is wrong.
    expect(json).toMatchObject({
      inserted: 0,
      skipped: 1,
      errors: [{ index: 0, reason: 'redacted' }],
    });
    expect(createMemory).not.toHaveBeenCalled();
  });

  it('accepts a normal row exported by this service, with its extra fields and a lowercase type', async () => {
    const exported = JSON.stringify({
      type: 'preference',
      content: 'prefers short answers',
      scope: 'USER',
      scopeRef: null,
      tags: [],
      category: null,
      priority: 5,
      sensitivity: 'NORMAL',
      pinned: false,
      source: 'USER_MANUAL',
      createdAt: new Date().toISOString(),
    });
    const { status, json } = await post({ ndjson: exported });
    expect(status).toBe(HttpStatus.CREATED);
    expect(json).toMatchObject({ inserted: 1, skipped: 0 });
  });

  it('reads a file with a BOM and Windows or old-Mac line endings', async () => {
    const bom = await post({
      ndjson: `${String.fromCharCode(0xfeff)}${[row('a'), row('b')].join(CRLF)}`,
    });
    expect(bom.json).toMatchObject({ inserted: 2, skipped: 0 });
    const cr = await post({ ndjson: [row('c'), row('d'), row('e')].join(CR) });
    expect(cr.json).toMatchObject({ inserted: 3, skipped: 0 });
  });

  it('passes only the five importable fields, always for the signed-in user', async () => {
    const hostile = row('x', {
      userId: 'victim',
      scope: 'WORKSPACE',
      scopeRef: 'ws-1',
      sensitivity: 'NORMAL',
      source: 'IMPORTED',
      priority: 100,
      expiresAt: '2030-01-01T00:00:00.000Z',
      provenanceJson: { a: 1 },
    });
    await post({ ndjson: hostile });
    expect(createMemory).toHaveBeenCalledTimes(1);
    const [calledUser, dto] = createMemory.mock.calls[0] as [string, Record<string, unknown>];
    expect(calledUser).toBe(userId);
    expect(Object.keys(dto).filter((key) => dto[key] !== undefined)).toEqual(['type', 'content']);
  });

  it('refuses 5,000 tiny lines (about 1 MB) with 400 and no DB call', async () => {
    const ndjson = Array.from({ length: 5_000 }, () => row('a')).join('\n');
    expect(ndjson.length).toBeGreaterThan(80_000);
    const { status, json } = await post({ ndjson });
    expect(status).toBe(HttpStatus.BAD_REQUEST);
    expect(json['message']).toBe('Validation failed');
    expect(createMemory).not.toHaveBeenCalled();
  });

  it('refuses blank-line floods without building a huge array, and counts only non-blank lines', async () => {
    const flood = '\n'.repeat(900_000);
    const blank = await post({ ndjson: `${flood}${row('only one')}${flood}` });
    expect(blank.status).toBe(HttpStatus.CREATED);
    expect(blank.json).toMatchObject({ inserted: 1 });
  });

  it('accepts exactly the line cap and refuses one line more', async () => {
    const atCap = Array.from({ length: MEMORY_IMPORT_MAX_LINES }, (_, i) => row(`m${String(i)}`));
    const ok = await post({ ndjson: atCap.join('\n') });
    expect(ok.status).toBe(HttpStatus.CREATED);
    expect(createMemory).toHaveBeenCalledTimes(MEMORY_IMPORT_MAX_LINES);

    createMemory.mockClear();
    const over = await post({ ndjson: [...atCap, row('one more')].join('\n') });
    expect(over.status).toBe(HttpStatus.BAD_REQUEST);
    expect(createMemory).not.toHaveBeenCalled();
  });

  it('skips a row over the memory content limit without a DB call and keeps the others', async () => {
    const huge = 'x'.repeat(250_001);
    const ndjson = [row('before'), row(huge), row('after')].join('\n');
    const { status, json } = await post({ ndjson });
    expect(status).toBe(HttpStatus.CREATED);
    expect(json).toMatchObject({
      inserted: 2,
      skipped: 1,
      errors: [{ index: 1, reason: 'content_too_long' }],
    });
    expect(createMemory).toHaveBeenCalledTimes(2);
  });

  it('counts hostile and wrong-typed rows as skipped, never as a crash', async () => {
    const nested = `{"type":"FACT","content":"x","tags":${'['.repeat(20_000)}${']'.repeat(20_000)}}`;
    const lines = [
      '[',
      '{"type":"FACT",',
      'null',
      '[]',
      '42',
      '"text"',
      nested,
      '['.repeat(100_000),
      JSON.stringify({ type: 'FACT', content: 123 }),
      JSON.stringify({ type: 'FACT', content: '' }),
      JSON.stringify({ type: 'FACT' }),
      JSON.stringify({ type: 7, content: 'x' }),
      JSON.stringify({ type: 'EVIL', content: 'x' }),
      JSON.stringify({ type: 'FACT', content: 'x', tags: 'a' }),
      JSON.stringify({ type: 'FACT', content: 'x', tags: Array.from({ length: 21 }, () => 't') }),
      JSON.stringify({ type: 'FACT', content: 'x', pinned: 'yes' }),
      JSON.stringify({ type: 'FACT', content: 'x', category: 'c'.repeat(65) }),
    ];
    const { status, json } = await post({ ndjson: lines.join('\n') });
    expect(status).toBe(HttpStatus.CREATED);
    expect(json).toMatchObject({ inserted: 0, skipped: lines.length, failed: 0 });
    expect(createMemory).not.toHaveBeenCalled();
    const reasons = (json['errors'] as Array<{ reason: string }>).map((e) => e.reason);
    expect(reasons).toContain('invalid_json');
    expect(reasons).toContain('invalid_row');
    expect(reasons).toContain('missing_content');
    expect(reasons).toContain('invalid_type');
  });

  it.each([
    ['a number', { ndjson: 123 }],
    ['an object', { ndjson: { a: 1 } }],
    ['an array', { ndjson: ['x'] }],
    ['null', { ndjson: null }],
    ['a missing field', {}],
    ['a body that is an array', []],
    ['a body that is a string', 'text'],
    ['a body that is not JSON', '{"ndjson":'],
    ['a field over the character cap', { ndjson: 'x'.repeat(MEMORY_IMPORT_NDJSON_MAX_CHARS + 1) }],
  ])('answers 400, never 500, for %s', async (_name, body) => {
    const { status } = await post(body as never);
    expect(status).toBe(HttpStatus.BAD_REQUEST);
    expect(createMemory).not.toHaveBeenCalled();
  });

  it('answers 413 for a body over the transport limit, not 500, with the standard body and nothing from the request', async () => {
    const marker = 'PRIVATE-MEMORY-TEXT-9f3a';
    const { status, json } = await post({ ndjson: `${marker}${'x'.repeat(5 * 1024 * 1024)}` });
    expect(status).toBe(HttpStatus.PAYLOAD_TOO_LARGE);
    expect(Object.keys(json).sort()).toEqual(['message', 'statusCode', 'timestamp']);
    expect(json['statusCode']).toBe(HttpStatus.PAYLOAD_TOO_LARGE);
    expect(json['message']).toBe('request entity too large');
    const text = JSON.stringify(json);
    expect(text).not.toContain(marker);
    expect(text).not.toMatch(/limit|expected|length|stack|at\s/iu);
    expect(createMemory).not.toHaveBeenCalled();
  });

  it('stops at the first plan limit: the rest are skipped with no further DB calls', async () => {
    createMemory
      .mockResolvedValueOnce({ id: 'm1' })
      .mockResolvedValueOnce({ id: 'm2' })
      .mockRejectedValueOnce(
        new BusinessException(
          'Memory item limit exceeded',
          'PLAN_MEMORY_ITEM_LIMIT_EXCEEDED',
          HttpStatus.TOO_MANY_REQUESTS,
        ),
      );
    const ndjson = Array.from({ length: 10 }, (_, i) => row(`m${String(i)}`)).join('\n');
    const { status, json } = await post({ ndjson });
    expect(status).toBe(HttpStatus.CREATED);
    expect(createMemory).toHaveBeenCalledTimes(3);
    expect(json).toMatchObject({
      inserted: 2,
      skipped: 8,
      failed: 0,
      stoppedReason: 'PLAN_MEMORY_ITEM_LIMIT_EXCEEDED',
    });
    const errors = json['errors'] as Array<{ index: number; reason: string }>;
    expect(errors).toHaveLength(8);
    // The row that hit the limit keeps its own code; every later row is only "not attempted".
    expect(errors[0]).toEqual({ index: 2, reason: 'PLAN_MEMORY_ITEM_LIMIT_EXCEEDED' });
    expect(errors.slice(1).every((e) => e.reason === 'not_attempted_plan_limit')).toBe(true);
    expect(errors.map((e) => e.index)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('stops too when memory is unavailable on the plan', async () => {
    createMemory.mockRejectedValue(
      new BusinessException(
        'Memory is unavailable on this plan',
        'PLAN_FEATURE_DISABLED',
        HttpStatus.FORBIDDEN,
      ),
    );
    const ndjson = Array.from({ length: 50 }, () => row('x')).join('\n');
    const { json } = await post({ ndjson });
    expect(createMemory).toHaveBeenCalledTimes(1);
    expect(json).toMatchObject({
      inserted: 0,
      skipped: 50,
      stoppedReason: 'PLAN_FEATURE_DISABLED',
    });
  });

  it('keeps going after an unexpected failure and never returns its message', async () => {
    createMemory
      .mockResolvedValueOnce({ id: 'm1' })
      .mockRejectedValueOnce(new Error('connect ECONNREFUSED 10.0.0.5:5432 password=hunter2'))
      .mockResolvedValueOnce({ id: 'm3' });
    const { json } = await post({ ndjson: [row('a'), row('b'), row('c')].join('\n') });
    expect(json).toMatchObject({
      inserted: 2,
      skipped: 1,
      failed: 1,
      stoppedReason: null,
      errors: [{ index: 1, reason: 'create_failed' }],
    });
    expect(JSON.stringify(json)).not.toContain('hunter2');
  });

  it('with the duplicate lookup stubbed off, a replay is still bounded by the plan limit', async () => {
    let stored = 0;
    const limit = 5;
    createMemory.mockImplementation(() => {
      if (stored >= limit) {
        return Promise.reject(
          new BusinessException(
            'Memory item limit exceeded',
            'PLAN_MEMORY_ITEM_LIMIT_EXCEEDED',
            HttpStatus.TOO_MANY_REQUESTS,
          ),
        );
      }
      stored += 1;
      return Promise.resolve({ id: `m${String(stored)}` });
    });
    const ndjson = [row('a'), row('b'), row('c')].join('\n');
    await post({ ndjson });
    const second = await post({ ndjson });
    expect(stored).toBe(limit);
    expect(second.json).toMatchObject({ inserted: 2, skipped: 1 });
    expect(createMemory).toHaveBeenCalledTimes(6);
  });
});
