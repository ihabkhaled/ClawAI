import { HttpStatus } from '@nestjs/common';
import { imageEditCapabilityOf, imageEditProviders } from '@claw/shared-utilities';

import { ImageFailureCode } from '../../../common/enums';
import { BusinessException } from '../../../common/errors';
import { MEDIA_SETTING_KEYS } from '../../tunable-settings/constants/media-setting-keys.constants';
import type { MediaSettingsService } from '../../tunable-settings/services/media-settings.service';
import { imageFailureMessage } from '../constants/image-failure.constants';
import type { GenerateImageParams } from '../types/image-generation.types';

/**
 * Refuses a new picture job, a retry or an attempt while an admin has the picture switch (or the
 * master media switch) off. Runs BEFORE any row, hold or provider call, on every picture path.
 */
export function assertPicturesEnabled(settings: MediaSettingsService): void {
  const on =
    settings.readMediaFlag(MEDIA_SETTING_KEYS.enabled) &&
    settings.readMediaFlag(MEDIA_SETTING_KEYS.imageEnabled);
  if (!on) {
    throw new BusinessException(
      imageFailureMessage(ImageFailureCode.PICTURES_DISABLED),
      ImageFailureCode.PICTURES_DISABLED,
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}

/** Pictures this request carries: the main reference and its extras (extras need a main one). */
export function referenceCountOf(
  params: Pick<GenerateImageParams, 'referenceImageBase64' | 'additionalReferences'>,
): number {
  return params.referenceImageBase64 === undefined
    ? 0
    : 1 + (params.additionalReferences?.length ?? 0);
}

/**
 * The most pictures a request may carry, before the row exists. A picked provider is held to its own
 * adapter limit; an AUTO job to the best adapter (the chain skips a rung that takes fewer). Both are
 * capped by the admin setting `media.image.referenceMax`.
 */
export function maxReferencesFor(
  provider: string,
  isAutoMode: boolean,
  referenceMax: number,
): number {
  const adapterMax = isAutoMode
    ? Math.max(0, ...imageEditProviders().map((entry) => entry.maxReferences))
    : (imageEditCapabilityOf(provider)?.maxReferences ?? 0);
  return Math.min(adapterMax, referenceMax);
}

/**
 * Answers 422 with the maximum (`max` on the body, rule 76 detail) when the request carries more
 * pictures than it may, so chat can say the number. Never cuts the list in silence.
 */
export function assertRequestedReferences(
  provider: string,
  count: number,
  isAutoMode: boolean,
  referenceMax: number,
): void {
  const allowed = maxReferencesFor(provider, isAutoMode, referenceMax);
  if (count > allowed) {
    throw new BusinessException(
      `${imageFailureMessage(ImageFailureCode.TOO_MANY_REFERENCES)} (${String(count)} attached, at most ${String(allowed)})`,
      ImageFailureCode.TOO_MANY_REFERENCES,
      HttpStatus.UNPROCESSABLE_ENTITY,
      { max: allowed },
    );
  }
}
