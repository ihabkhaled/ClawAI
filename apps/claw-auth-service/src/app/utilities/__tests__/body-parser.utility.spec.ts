import type { AddressInfo } from 'node:net';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import {
  JWT_ALGORITHM,
  USER_JWT_AUDIENCE,
  USER_JWT_ISSUER,
  USER_TOKEN_KIND,
} from '@claw/shared-constants';
import { UserRole } from '@claw/shared-types';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { configureBodyParser } from '../body-parser.utility';

vi.mock('../../config/app.config', () => ({
  AppConfig: {
    get: () => ({ INTER_SERVICE_AUTH_TOKEN: 't'.repeat(32), JWT_SECRET: 'j'.repeat(32) }),
  },
}));

const SERVICE = `Service ${'t'.repeat(32)}`;
const WRONG = `Service ${'w'.repeat(32)}`;

function bearer(secret: string, role: UserRole = UserRole.ADMIN): string {
  const token = jwt.sign(
    {
      sub: 'user-1',
      email: 'user@example.com',
      role,
      sessionId: 'session-1',
      tokenKind: USER_TOKEN_KIND,
    },
    secret,
    { algorithm: JWT_ALGORITHM, audience: USER_JWT_AUDIENCE, issuer: USER_JWT_ISSUER },
  );
  return `Bearer ${token}`;
}

const ADMIN = bearer('j'.repeat(32));
const FORGED = bearer('f'.repeat(32));
const NOT_ADMIN = bearer('j'.repeat(32), UserRole.USER);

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

  describe('credit job lookup and refund', () => {
    it.each(['/api/v1/internal/credit/job-debits', '/api/v1/internal/credit/job-refund'])(
      'accepts its largest real body on %s',
      async (path) => {
        expect((await post(path, 300_000, SERVICE)).status).toBe(200);
      },
    );

    it.each(['/api/v1/internal/credit/job-debits', '/api/v1/internal/credit/job-refund'])(
      'still has a ceiling on %s',
      async (path) => {
        expect((await post(path, 600_000, SERVICE)).status).toBe(413);
      },
    );

    it.each(['/api/v1/internal/credit/job-debits', '/api/v1/internal/credit/job-refund'])(
      'keeps a caller with no credential at 100 kB on %s',
      async (path) => {
        expect((await post(path, 150_000)).status).toBe(413);
      },
    );

    it.each(['/api/v1/internal/credit/job-debits', '/api/v1/internal/credit/job-refund'])(
      'keeps a wrong credential at 100 kB on %s',
      async (path) => {
        expect((await post(path, 150_000, WRONG)).status).toBe(413);
      },
    );
  });

  describe('plan model access', () => {
    it.each(['/api/v1/admin/plans/plan-1/model-access'])(
      'accepts its largest real body on %s',
      async (path) => {
        expect((await post(path, 7_000_000, ADMIN)).status).toBe(200);
      },
    );

    it.each(['/api/v1/admin/plans/plan-1/model-access'])(
      'still has a ceiling on %s',
      async (path) => {
        expect((await post(path, 9_000_000, ADMIN)).status).toBe(413);
      },
    );

    it.each(['/api/v1/admin/plans/plan-1/model-access'])(
      'keeps a caller with no credential at 100 kB on %s',
      async (path) => {
        expect((await post(path, 150_000)).status).toBe(413);
      },
    );

    it.each(['/api/v1/admin/plans/plan-1/model-access'])(
      'keeps a wrong credential at 100 kB on %s',
      async (path) => {
        expect((await post(path, 150_000, FORGED)).status).toBe(413);
      },
    );

    it.each(['/api/v1/admin/plans/plan-1/model-access'])(
      'keeps a signed-in user who is not an administrator at 100 kB on %s',
      async (path) => {
        expect((await post(path, 150_000, NOT_ADMIN)).status).toBe(413);
      },
    );
  });

  it.each(['/api/v1/auth/login', '/api/v1/auth/register', '/api/v1/internal/credit/reserve'])(
    'keeps every other route at 100 kB: %s',
    async (path) => {
      expect((await post(path, 150_000, SERVICE)).status).toBe(413);
    },
  );

  it('still parses an ordinary body from anyone', async () => {
    const response = await post('/api/v1/auth/login', 1_000);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ parsed: true });
  });
});
