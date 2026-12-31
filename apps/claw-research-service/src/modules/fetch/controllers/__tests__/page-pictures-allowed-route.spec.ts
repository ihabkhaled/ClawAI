import { type INestApplication, Module } from '@nestjs/common';
import { APP_FILTER, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { GlobalExceptionFilter } from '../../../../app/filters/global-exception.filter';
import { ServiceTokenGuard } from '../../../../app/guards/service-token.guard';
import { FetchService } from '../../services/fetch.service';
import { setAdminBlockedDomains } from '../../utilities/reading-block-registry.utility';
import { PagePicturesInternalController } from '../page-pictures-internal.controller';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      INTER_SERVICE_AUTH_TOKEN: 't'.repeat(32),
      RESEARCH_DOMAIN_ALLOWLIST: [],
      RESEARCH_DOMAIN_BLOCKLIST: ['listed.example'],
    }),
  },
}));

const unused = {} as never;

@Module({
  controllers: [PagePicturesInternalController],
  providers: [
    Reflector,
    ServiceTokenGuard,
    {
      provide: FetchService,
      useFactory: () => new FetchService(unused, unused, unused, unused, unused),
    },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
  ],
})
class AllowedAddressesTestModule {}

const TOKEN = `Service ${'t'.repeat(32)}`;

describe('the route chat-service asks where a picture may come from', () => {
  let app: INestApplication;
  let base = '';

  beforeAll(async () => {
    setAdminBlockedDomains(['removed.example']);
    const built = await Test.createTestingModule({
      imports: [AllowedAddressesTestModule],
    }).compile();
    app = built.createNestApplication();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });
  afterAll(async () => {
    setAdminBlockedDomains([]);
    await app.close();
  });

  const post = (body: unknown, authorization: string): Promise<Response> =>
    fetch(`${base}/internal/research/page-pictures/allowed`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization },
      body: JSON.stringify(body),
    });

  it('leaves out what the operator list and the admin block list refuse', async () => {
    const urls = [
      'https://fine.example/1.jpg',
      'https://cdn.removed.example/2.jpg',
      'https://listed.example/3.jpg',
      'not a link',
    ];
    const answer = await post({ urls }, TOKEN);

    expect(answer.status).toBe(200);
    await expect(answer.json()).resolves.toEqual({ allowed: ['https://fine.example/1.jpg'] });
  });

  it('refuses a browser, a wrong token and a body with nothing to ask', async () => {
    const body = { urls: ['https://fine.example/1.jpg'] };
    expect((await post(body, 'Bearer a.user.token')).status).toBe(401);
    expect((await post(body, `Service ${'x'.repeat(32)}`)).status).toBe(401);
    expect((await post({ urls: [] }, TOKEN)).status).toBe(400);
  });
});
