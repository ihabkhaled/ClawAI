import { Logger } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as utilities from '../../../../common/utilities';
import { ContentPrecheckSurface } from '../../enums/content-precheck-surface.enum';
import { readContentPrecheckRefusal } from '../content-precheck.utility';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ IMAGE_SERVICE_URL: 'http://image-service' }) },
}));
vi.mock('../../../../common/utilities', () => ({
  buildInterServiceAuthHeader: () => 'Service x',
  httpRequest: vi.fn(),
}));

const httpRequest = vi.mocked(utilities.httpRequest);
const request = { surface: ContentPrecheckSurface.VIDEO_PROJECT, texts: ['PRIVATE WORDS'] };

describe('readContentPrecheckRefusal when the check cannot answer', () => {
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  beforeEach(() => vi.clearAllMocks());

  const logged = (): string => warn.mock.calls.map((call) => String(call[0])).join('\n');

  it('goes on and warns with the surface and the status', async () => {
    httpRequest.mockResolvedValueOnce({ ok: false, status: 500, data: {} } as never);
    await expect(readContentPrecheckRefusal(request as never)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(logged()).toContain(request.surface);
    expect(logged()).toContain('status=500');
    expect(logged()).not.toContain('PRIVATE');
  });

  it('goes on and warns with the surface and the error name', async () => {
    const error = new Error('PRIVATE WORDS in a message');
    error.name = 'TimeoutError';
    httpRequest.mockRejectedValueOnce(error);
    await expect(readContentPrecheckRefusal(request as never)).resolves.toBeUndefined();
    expect(logged()).toContain(request.surface);
    expect(logged()).toContain('TimeoutError');
    expect(logged()).not.toContain('PRIVATE');
  });

  it('says nothing when the request is allowed', async () => {
    httpRequest.mockResolvedValueOnce({ ok: true, status: 200, data: {} } as never);
    await readContentPrecheckRefusal(request as never);
    expect(warn).not.toHaveBeenCalled();
  });
});
