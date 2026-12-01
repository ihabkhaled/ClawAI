import 'reflect-metadata';

import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../app/config/app.config';
import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { ResearchRunRepository } from '../../research/repositories/research-run.repository';
import { ResearchSourceRepository } from '../../research/repositories/research-source.repository';
import { CitationsInternalController } from '../controllers/citations-internal.controller';
import { CitationVerificationService } from '../services/citation-verification.service';

const TOKEN = 'test-inter-service-token-0123456789abcdef';

/** The real route over HTTP: guard, pipe, filter, service. */
describe('POST internal/research/citations/verify', () => {
  let app: INestApplication;
  let base = '';
  const findById = vi.fn(async (id: string, userId: string) =>
    id === 'run-1' && userId === 'owner'
      ? {
          id,
          bundle: {
            items: [
              { url: 'https://a.example/p?utm_source=x', snippet: 'Inflation fell to 24.1%.' },
            ],
          },
        }
      : null,
  );
  const findByRun = vi.fn(async () => [
    { url: 'https://a.example/p', excerpt: 'The longer stored page: prices of bread rose again.' },
  ]);

  beforeAll(async () => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({ INTER_SERVICE_AUTH_TOKEN: TOKEN } as never);
    const module = await Test.createTestingModule({
      controllers: [CitationsInternalController],
      providers: [
        CitationVerificationService,
        { provide: ResearchRunRepository, useValue: { findById } },
        { provide: ResearchSourceRepository, useValue: { findByRun } },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.listen(0);
    base = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
    vi.restoreAllMocks();
  });

  const post = (body: unknown, token: string | null = TOKEN): Promise<Response> =>
    fetch(`${base.replace('[::1]', '127.0.0.1')}/internal/research/citations/verify`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token === null ? {} : { authorization: `Service ${token}` }),
      },
      body: JSON.stringify(body),
    });

  const body = (citations: unknown, userId = 'owner'): unknown => ({
    userId,
    runId: 'run-1',
    citations,
  });

  it('verifies quotes against delivered and stored text, and refuses the rest', async () => {
    const response = await post(
      body([
        { url: 'https://a.example/p', quote: 'inflation fell to 24.1%' },
        { url: 'https://www.a.example/p/', quote: 'prices of bread rose again' },
        { url: 'https://a.example/p', quote: 'inflation rose to a record high' },
        { url: 'https://a.example/p' },
        { url: 'https://invented.example/x', quote: 'inflation fell to 24.1%' },
      ]),
    );

    expect(response.status).toBe(200);
    const json = (await response.json()) as { results: Array<{ status: string }> };
    expect(json.results.map((result) => result.status)).toEqual([
      'VERIFIED',
      'VERIFIED',
      'QUOTE_NOT_FOUND',
      'URL_ONLY',
      'URL_NOT_IN_EVIDENCE',
    ]);
  });

  it("answers 404 for another user's run", async () => {
    const response = await post(body([{ url: 'https://a.example/p' }], 'someone-else'));
    expect(response.status).toBe(404);
  });

  it('refuses a missing or wrong service token', async () => {
    expect((await post(body([{ url: 'https://a.example/p' }]), null)).status).toBe(401);
    expect((await post(body([{ url: 'https://a.example/p' }]), 'wrong')).status).toBe(401);
  });

  it('refuses oversized input', async () => {
    const many = Array.from({ length: 51 }, () => ({ url: 'https://a.example/p' }));
    expect((await post(body(many))).status).toBe(400);
    expect(
      (await post(body([{ url: 'https://a.example/p', quote: 'x'.repeat(601) }]))).status,
    ).toBe(400);
  });
});
