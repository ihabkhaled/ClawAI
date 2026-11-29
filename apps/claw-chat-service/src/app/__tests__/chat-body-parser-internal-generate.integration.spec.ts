import { Body, Controller, INestApplication, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { vi } from 'vitest';

import { GlobalExceptionFilter } from '../filters/global-exception.filter';
import { configureChatBodyParser } from '../utilities/chat-body-parser.utility';

const TOKEN = 'service-token-for-the-body-parser-spec';

vi.mock('../config/app.config', () => ({
  AppConfig: {
    get: () => ({ INTER_SERVICE_AUTH_TOKEN: 'service-token-for-the-body-parser-spec' }),
  },
}));

@Controller('internal/chat')
class ProbeController {
  @Post('generate')
  generate(@Body() body: { content: string }): { length: number } {
    return { length: body.content.length };
  }

  @Post('generate-stream')
  stream(@Body() body: { content: string }): { length: number } {
    return { length: body.content.length };
  }

  @Post('generate/extra')
  extra(@Body() body: { content: string }): { length: number } {
    return { length: body.content.length };
  }
}

describe('the larger body limit of POST /internal/chat/generate', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    const moduleReference = await Test.createTestingModule({
      controllers: [ProbeController],
    }).compile();
    const expressApp = moduleReference.createNestApplication<NestExpressApplication>();
    configureChatBodyParser(expressApp);
    expressApp.setGlobalPrefix('api/v1');
    expressApp.useGlobalFilters(new GlobalExceptionFilter());
    await expressApp.listen(0, '127.0.0.1');
    app = expressApp;
    baseUrl = await expressApp.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  const post = (path: string, bytes: number, authorization?: string): Promise<Response> =>
    fetch(`${baseUrl}/api/v1/internal/chat/${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authorization === undefined ? {} : { Authorization: authorization }),
      },
      body: JSON.stringify({ content: 'x'.repeat(bytes) }),
    });

  it('accepts a full image payload from a caller holding the service token', async () => {
    const response = await post('generate', 4_500_000, `Service ${TOKEN}`);

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ length: 4_500_000 });
  });

  it('is still bounded for that caller', async () => {
    expect((await post('generate', 6_400_000, `Service ${TOKEN}`)).status).toBe(413);
  });

  it.each([
    ['no token', undefined],
    ['a wrong token', 'Service nope'],
    ['a bearer token', `Bearer ${TOKEN}`],
  ])('keeps the default limit with %s', async (_label, authorization) => {
    expect((await post('generate', 1_100_000, authorization)).status).toBe(413);
  });

  it.each([['generate-stream'], ['generate/extra']])(
    'keeps the default limit on %s even with the token',
    async (path) => {
      expect((await post(path, 1_100_000, `Service ${TOKEN}`)).status).toBe(413);
    },
  );

  it('still parses an ordinary small body on the path without a token', async () => {
    expect((await post('generate', 100)).status).toBe(201);
  });
});
