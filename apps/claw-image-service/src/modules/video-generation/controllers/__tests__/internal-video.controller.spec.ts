import { vi } from 'vitest';

import { cancelVideoSchema } from '../../dto/generate-video.dto';
import { InternalVideoController } from '../internal-video.controller';

describe('InternalVideoController cancel', () => {
  const service = { cancelGenerationForUser: vi.fn() };
  const controller = new InternalVideoController(service as never);

  it('cancels as the named owner and returns {id, status, cancelled}', async () => {
    service.cancelGenerationForUser.mockResolvedValue({
      id: 'v1',
      status: 'COMPLETED',
      cancelled: false,
    });

    const result = await controller.cancel('v1', { userId: 'u1' });

    expect(service.cancelGenerationForUser).toHaveBeenCalledWith('v1', 'u1');
    expect(result).toEqual({ id: 'v1', status: 'COMPLETED', cancelled: false });
  });

  it('requires userId', () => {
    expect(cancelVideoSchema.safeParse({}).success).toBe(false);
  });
});

describe('InternalVideoController stored file', () => {
  it('asks for the file as the named owner', async () => {
    const service = { getStoredFileForUser: vi.fn().mockResolvedValue({ fileId: 'f1' }) };
    const controller = new InternalVideoController(service as never);

    expect(await controller.getStoredFile('g1', { userId: 'u1' })).toEqual({ fileId: 'f1' });
    expect(service.getStoredFileForUser).toHaveBeenCalledWith('g1', 'u1');
  });
});
