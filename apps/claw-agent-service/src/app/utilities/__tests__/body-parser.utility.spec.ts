import type { AddressInfo } from 'node:net';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { configureBodyParser } from '../body-parser.utility';

const DEVICE = 'Bearer device-credential';

@Module({})
class EmptyModule {}

/** The wiring `main.ts` runs, over real HTTP, with a handler that reports what was parsed. */
describe('JSON body limits (TD-032)', () => {
  let app: NestExpressApplication;
  let baseUrl = '';

  beforeAll(async () => {
    app = await NestFactory.create<NestExpressApplication>(EmptyModule, {
      logger: false,
      rawBody: true,
    });
    configureBodyParser(app);
    app.use((request: Request & { rawBody?: Buffer }, response: Response) => {
      response.json({ parsed: request.body !== undefined, rawBytes: request.rawBody?.length });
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

  describe('command output', () => {
    it.each([
      '/api/v1/agent/commands/cmd-1/complete',
      '/api/v1/agent/commands/cmd-1/chunks',
      '/api/v1/agent/runners/jobs/cmd-1/complete',
    ])('accepts its largest real body on %s', async (path) => {
      expect((await post(path, 800_000, DEVICE)).status).toBe(200);
    });

    it.each([
      '/api/v1/agent/commands/cmd-1/complete',
      '/api/v1/agent/commands/cmd-1/chunks',
      '/api/v1/agent/runners/jobs/cmd-1/complete',
    ])('still has a ceiling on %s', async (path) => {
      expect((await post(path, 1_100_000, DEVICE)).status).toBe(413);
    });

    it.each([
      '/api/v1/agent/commands/cmd-1/complete',
      '/api/v1/agent/commands/cmd-1/chunks',
      '/api/v1/agent/runners/jobs/cmd-1/complete',
    ])('keeps a caller with no credential at 100 kB on %s', async (path) => {
      expect((await post(path, 150_000)).status).toBe(413);
    });
  });

  it.each(['/api/v1/agent/channels/user-1', '/api/v1/agent/organizations/acme/sso/callback'])(
    'keeps every other route at 100 kB: %s',
    async (path) => {
      expect((await post(path, 150_000, DEVICE)).status).toBe(413);
    },
  );

  it('still parses an ordinary body from anyone', async () => {
    const response = await post('/api/v1/agent/channels/user-1', 1_000);
    expect(response.status).toBe(200);
    // The signed webhooks verify these exact bytes.
    await expect(response.json()).resolves.toEqual({ parsed: true, rawBytes: 1_012 });
  });
});
