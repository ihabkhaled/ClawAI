// ADR-251: the platform-paid route is reachable with the inter-service token only.

import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { ServiceTokenGuard } from '../../../../app/guards/service-token.guard';
import { type TranscriptionMediaService } from '../../services/transcription-media.service';
import { FilesMediaInternalController } from '../files-media-internal.controller';

describe('FilesMediaInternalController', () => {
  it('is guarded by the service token for every route it has', () => {
    const guards = new Reflector().get<unknown[]>('__guards__', FilesMediaInternalController);
    expect(guards).toContain(ServiceTokenGuard);
  });

  it('hands the body and who is waiting to the service', async () => {
    const service = { transcribeMedia: vi.fn().mockResolvedValue({ outcome: 'NO_SPEECH' }) };
    const controller = new FilesMediaInternalController(
      service as unknown as TranscriptionMediaService,
    );
    const response = { on: vi.fn(), destroyed: false, writableFinished: false };
    const body = { requestId: 'job-1' } as never;

    await controller.transcribeMedia(body, '150000', response as never);

    expect(service.transcribeMedia).toHaveBeenCalledWith(
      body,
      expect.objectContaining({ timeoutMs: 150_000 }),
    );
  });
});
