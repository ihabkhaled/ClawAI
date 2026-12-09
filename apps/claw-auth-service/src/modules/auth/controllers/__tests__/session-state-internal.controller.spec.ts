import { describe, expect, it, vi } from 'vitest';
import { ServiceUnavailableException } from '@nestjs/common';

import { SessionStateInternalController } from '../session-state-internal.controller';

describe('SessionStateInternalController', () => {
  it('answers what the revocation cache says about the session', async () => {
    const readSessionState = vi
      .fn()
      .mockResolvedValue({ revoked: true, passwordChangeSatisfied: false });
    const controller = new SessionStateInternalController({ readSessionState } as never);

    await expect(controller.getState('s1')).resolves.toEqual({
      revoked: true,
      passwordChangeSatisfied: false,
    });
    expect(readSessionState).toHaveBeenCalledWith('s1');
  });

  it('lets the 503 from an unreadable cache through, so the caller refuses', async () => {
    const readSessionState = vi.fn().mockRejectedValue(new ServiceUnavailableException());
    const controller = new SessionStateInternalController({ readSessionState } as never);

    await expect(controller.getState('s1')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
