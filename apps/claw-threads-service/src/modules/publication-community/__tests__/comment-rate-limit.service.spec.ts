import { HttpException } from '@nestjs/common';

import { COMMENT_RATE_LIMIT_ERROR_CODE } from '../constants/comment-rate-limit.constants';
import { CommentRateLimitService } from '../services/comment-rate-limit.service';
import {
  createLoadedSettingsReader,
  createSettingsReader as createSettingsReaderNeverLoaded,
  storedRow,
} from '../../tunable-settings/__tests__/support/settings-reader.helper';

describe('CommentRateLimitService', () => {
  it('allows a user under the limit (the default, 5 a minute, is what ran before the setting)', async () => {
    const repo = { countSince: vi.fn().mockResolvedValue(4) };
    const service = new CommentRateLimitService(repo as never, await createLoadedSettingsReader());
    await expect(service.assertAllowed('u1')).resolves.toBeUndefined();
  });

  it('answers 429 with a coded body at the limit', async () => {
    const repo = { countSince: vi.fn().mockResolvedValue(5) };
    const error = await new CommentRateLimitService(
      repo as never,
      await createLoadedSettingsReader(),
    )
      .assertAllowed('u1')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
    expect((error as HttpException).getResponse()).toMatchObject({
      code: COMMENT_RATE_LIMIT_ERROR_CODE,
    });
  });

  it('reads the limit on every comment: a tightened setting refuses at once, a loosened one allows', async () => {
    let rows = [storedRow('threads.commentsPerMinute', '2', 2)];
    const reader = await createLoadedSettingsReader(async () => rows);
    const repo = { countSince: vi.fn().mockResolvedValue(2) };
    const service = new CommentRateLimitService(repo as never, reader);

    await expect(service.assertAllowed('u1')).rejects.toMatchObject({ status: 429 });

    rows = [storedRow('threads.commentsPerMinute', '8', 3)];
    await reader.refresh();
    await expect(service.assertAllowed('u1')).resolves.toBeUndefined();
  });

  it('counts a one minute window ending now, and still serves the default before the registry was ever read', async () => {
    const repo = { countSince: vi.fn().mockResolvedValue(5) };
    const service = new CommentRateLimitService(repo as never, createSettingsReaderNeverLoaded());
    const now = new Date('2026-12-12T10:00:00.000Z');

    await expect(service.assertAllowed('u1', now)).rejects.toMatchObject({ status: 429 });
    expect(repo.countSince).toHaveBeenCalledWith('u1', new Date('2026-12-12T09:59:00.000Z'));
  });
});
