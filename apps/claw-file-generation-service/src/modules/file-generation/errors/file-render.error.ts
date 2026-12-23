import { type FileErrorParams } from '@claw/shared-types';

import { type FileRenderErrorCode } from '../enums/file-render-error-code.enum';

/**
 * Why a file could not be made from this content. The message is written here and safe to show:
 * it never carries the user's text.
 */
export class FileRenderError extends Error {
  constructor(
    readonly code: FileRenderErrorCode,
    message: string,
    readonly params?: FileErrorParams,
  ) {
    super(message);
    this.name = 'FileRenderError';
  }
}
