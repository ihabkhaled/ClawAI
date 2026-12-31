import {
  Controller,
  HttpCode,
  type INestApplication,
  Module,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { buildThrottlerOptions } from '@claw/shared-auth';
import { CachedSettingsReader } from '@claw/shared-settings';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DeepShareThrottleGuard } from '../guards/deep-share-throttle.guard';

/** The throttler wired as `app.module.ts` wires it: the test client is a loopback (trusted) proxy. */
@Controller('shared')
class ProbeController {
  @Post()
  @HttpCode(200)
  @UseGuards(DeepShareThrottleGuard)
  read(): string {
    return 'ok';
  }
}

const reader = {
  get: (definition: { key: string; default: unknown }) =>
    definition.key.endsWith('readsPerAddressPerMinute') ? 2 : definition.default,
};

@Module({
  imports: [ThrottlerModule.forRoot(buildThrottlerOptions({ ttl: 60_000, limit: 100_000 }))],
  controllers: [ProbeController],
  providers: [DeepShareThrottleGuard, { provide: CachedSettingsReader, useValue: reader }],
})
class ProbeModule {}

describe('the shared link limit behind a proxy', () => {
  let app: INestApplication;
  let base: string;

  const read = async (visitor: string): Promise<number> => {
    const response = await fetch(`${base}/shared`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-real-ip': visitor },
      body: JSON.stringify({ token: 't' }),
    });
    return response.status;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [ProbeModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });
  afterAll(async () => {
    await app.close();
  });

  it('counts each visitor the proxy names apart, so one cannot 429 the rest', async () => {
    expect([await read('203.0.113.1'), await read('203.0.113.1')]).toEqual([200, 200]);
    expect(await read('203.0.113.1')).toBe(429);
    expect(await read('203.0.113.2')).toBe(200);
  });
});
