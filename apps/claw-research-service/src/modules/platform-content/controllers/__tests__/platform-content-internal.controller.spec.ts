import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { ServiceTokenGuard } from '../../../../app/guards/service-token.guard';
import { readPlatformContentSchema } from '../../dto/read-platform-content.dto';
import { PlatformContentInternalController } from '../platform-content-internal.controller';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ INTER_SERVICE_AUTH_TOKEN: 't'.repeat(32) }) },
}));

const context = (authorization?: string) =>
  ({ switchToHttp: () => ({ getRequest: () => ({ headers: { authorization } }) }) }) as never;

describe('PlatformContentInternalController', () => {
  it('is guarded by the service token only', () => {
    const guards = Reflect.getMetadata(
      '__guards__',
      PlatformContentInternalController,
    ) as unknown[];
    expect(guards).toContain(ServiceTokenGuard);
    const guard = new ServiceTokenGuard();
    expect(() => guard.canActivate(context())).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(context('Bearer abc'))).toThrow(UnauthorizedException);
    expect(guard.canActivate(context(`Service ${'t'.repeat(32)}`))).toBe(true);
  });

  it('is mounted under internal/ and reads through the service', async () => {
    expect(Reflect.getMetadata('path', PlatformContentInternalController)).toBe(
      'internal/platform-content',
    );
    const read = vi.fn(async () => ({ status: 'unsupported', message: 'm' }));
    const controller = new PlatformContentInternalController({ read } as never);
    await controller.read({ url: 'https://x.example', userId: 'u' });
    expect(read).toHaveBeenCalledWith({ url: 'https://x.example', userId: 'u' });
  });

  it('rejects unknown fields and a bad timeout', () => {
    const base = { url: 'https://a.b', userId: 'u' };
    expect(readPlatformContentSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
    expect(readPlatformContentSchema.safeParse({ ...base, timeoutMs: 5 }).success).toBe(false);
    expect(readPlatformContentSchema.safeParse(base).success).toBe(true);
  });
});
