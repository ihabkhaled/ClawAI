import type { AddressInfo } from 'node:net';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { configureBodyParser } from '../body-parser.utility';

vi.mock('../../config/app.config', () => ({
  AppConfig: { get: () => ({ INTER_SERVICE_AUTH_TOKEN: 't'.repeat(32) }) },
}));

const SERVICE = `Service ${'t'.repeat(32)}`;
const WRONG = `Service ${'w'.repeat(32)}`;

@Module({})
class EmptyModule {}

/** The wiring `main.ts` runs, over real HTTP, with a handler that reports what was parsed. */
describe('JSON body limits (TD-032)', () => {
  let app: NestExpressApplication;
  let baseUrl = '';

  beforeAll(async () => {
    app = await NestFactory.create<NestExpressApplication>(EmptyModule, { logger: false });
    configureBodyParser(app);
    app.use((request: Request & { rawBody?: Buffer }, response: Response) => {
      response.json({ parsed: request.body !== undefined });
    });
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${String(port)}`;
  });

  afterAll(async () => {
    await app.close();
  });

  function post(path: string, size: number, authorization?: string): Promise<globalThis.Response> {
    return fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authorization === undefined ? {} : { Authorization: authorization }),
      },
      body: JSON.stringify({ value: 'a'.repeat(size) }),
    });
  }

  describe('internal runs and citation checks', () => {
    it.each(['/api/v1/internal/research/runs', '/api/v1/internal/research/citations/verify'])(
      'accepts its largest real body on %s',
      async (path) => {
        expect((await post(path, 170_000, SERVICE)).status).toBe(200);
      },
    );

    it.each(['/api/v1/internal/research/runs', '/api/v1/internal/research/citations/verify'])(
      'still has a ceiling on %s',
      async (path) => {
        expect((await post(path, 300_000, SERVICE)).status).toBe(413);
      },
    );

    it.each(['/api/v1/internal/research/runs', '/api/v1/internal/research/citations/verify'])(
      'keeps a caller with no credential at 100 kB on %s',
      async (path) => {
        expect((await post(path, 150_000)).status).toBe(413);
      },
    );

    it.each(['/api/v1/internal/research/runs', '/api/v1/internal/research/citations/verify'])(
      'keeps a wrong credential at 100 kB on %s',
      async (path) => {
        expect((await post(path, 150_000, WRONG)).status).toBe(413);
      },
    );
  });

  it.each(['/api/v1/research/runs', '/api/v1/internal/research/fetch'])(
    'keeps every other route at 100 kB: %s',
    async (path) => {
      expect((await post(path, 150_000, SERVICE)).status).toBe(413);
    },
  );

  it('still parses an ordinary body from anyone', async () => {
    const response = await post('/api/v1/research/runs', 1_000);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ parsed: true });
  });
});
