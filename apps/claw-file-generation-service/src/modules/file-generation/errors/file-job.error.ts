import { type FileErrorCode, type FileErrorParams } from '@claw/shared-types';

import { type RenderInfo } from '../types/file-render-job.types';

/** An expected failure of a job, with the shared code and its numbers. It never carries the user's text. */
export class FileJobError extends Error {
  constructor(
    readonly code: FileErrorCode,
    readonly params: FileErrorParams = {},
    readonly info?: RenderInfo,
  ) {
    super(code);
    this.name = 'FileJobError';
  }
}
