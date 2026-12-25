import { HttpStatus } from '@nestjs/common';
import type { PaygMeter } from '@claw/shared-entitlements';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BusinessException } from '../../../../common/errors';
import type { ComfyUIProgressAdapter } from '../../../runtime-progress/adapters/comfyui-progress.adapter';
import type { StableDiffusionWebuiProgressAdapter } from '../../../runtime-progress/adapters/stable-diffusion-webui-progress.adapter';
import { mediaSettingsStub } from '../../__tests__/fixtures/media-settings.fixture';
import { generateWithStableDiffusion } from '../../adapters/stable-diffusion.adapter';
import { ImageExecutionManager } from '../image-execution.manager';
import type { ImagePlanGateManager } from '../image-plan-gate.manager';

vi.mock('@common/utilities');
vi.mock('../../adapters/stable-diffusion.adapter');
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn().mockReturnValue({}) },
}));

// Our own image servers take no credit hold, so bought credit must not carry an ended trial to them.
describe('ImageExecutionManager: a local picture and an ended trial', () => {
  const assertTrialLive = vi.fn();
  const comfy = { streamGenerate: vi.fn() };
  const manager = new ImageExecutionManager(
    comfy as unknown as ComfyUIProgressAdapter,
    {} as PaygMeter,
    { observe: vi.fn() } as unknown as StableDiffusionWebuiProgressAdapter,
    mediaSettingsStub(),
    { assertTrialLive } as unknown as ImagePlanGateManager,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    assertTrialLive.mockRejectedValue(
      new BusinessException('Plan trial expired', 'PLAN_TRIAL_EXPIRED', HttpStatus.FORBIDDEN),
    );
  });

  it.each(['IMAGE_LOCAL', 'IMAGE_LOCAL_COMFYUI'])(
    'refuses %s before anything is generated',
    async (provider) => {
      await expect(
        manager.execute({
          prompt: 'a red apple',
          provider,
          model: 'sdxl',
          userId: 'u1',
          requestId: 'g1:a',
        }),
      ).rejects.toMatchObject({ code: 'PLAN_TRIAL_EXPIRED' });

      expect(assertTrialLive).toHaveBeenCalledWith('u1');
      expect(generateWithStableDiffusion).not.toHaveBeenCalled();
      expect(comfy.streamGenerate).not.toHaveBeenCalled();
    },
  );
});
