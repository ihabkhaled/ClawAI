import { vi } from 'vitest';

import { VideoGenerationStatus } from '../../../../generated/prisma';
import { VIDEO_ACTIVE_STATUSES } from '../../constants/video-generation.constants';
import { VideoGenerationRepository } from '../video-generation.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

describe('VideoGenerationRepository.setOperation', () => {
  it('only moves an active row, so a Stop during a blocking start is not undone', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const repository = new VideoGenerationRepository(
      prismaDouble({ videoGeneration: { updateMany } }),
    );

    await repository.setOperation('video-1', 'omni:abc');

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'video-1', status: { in: [...VIDEO_ACTIVE_STATUSES] } },
      data: { providerOperationId: 'omni:abc', status: VideoGenerationStatus.GENERATING },
    });
    expect(VIDEO_ACTIVE_STATUSES).not.toContain(VideoGenerationStatus.CANCELLED);
  });
});

describe('VideoGenerationRepository.claim', () => {
  it('is one conditional write on a row quiet since the lease began', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const repository = new VideoGenerationRepository(
      prismaDouble({ videoGeneration: { updateMany } }),
    );
    const quietBefore = new Date('2026-12-24T10:00:00Z');

    await expect(repository.claim('video-1', quietBefore)).resolves.toBe(false);

    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: 'video-1',
        status: { in: [...VIDEO_ACTIVE_STATUSES] },
        updatedAt: { lt: quietBefore },
      },
      data: { updatedAt: expect.any(Date) },
    });
  });
});
