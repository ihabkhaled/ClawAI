import { FileErrorCode, type FileErrorParams } from '@claw/shared-types';

import { DISK_FULL_MESSAGE } from './image.constants';

/** An expected failure inside the engine; `run` turns it into the honest result. */
export class ImageFailure extends Error {
  constructor(
    readonly errorCode: FileErrorCode,
    readonly errorParams?: FileErrorParams,
  ) {
    super(errorCode);
    this.name = 'ImageFailure';
  }
}

/** Large pictures are unpacked through a scratch disk that every job shares: once full, it is busy. */
export function isDiskFull(error: unknown): boolean {
  return error instanceof Error && DISK_FULL_MESSAGE.test(error.message);
}

/** Why a picture could not be read. A full disk says nothing about the picture: it is not damaged. */
export function decodeFailure(error: unknown): ImageFailure {
  return new ImageFailure(isDiskFull(error) ? FileErrorCode.BUSY : FileErrorCode.SOURCE_CORRUPT);
}
