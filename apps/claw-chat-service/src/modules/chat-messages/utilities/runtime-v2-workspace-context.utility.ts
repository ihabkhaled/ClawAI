import { HttpStatus } from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import { RUNTIME_V2_WORKSPACE_CONTEXT_TOO_LARGE_CODE } from '../constants/runtime-v2-admission.constants';

/**
 * Refuses a run start whose workspace context is larger than the live setting
 * `chat.runtimeV2WorkspaceContextMaxBytes`. The schema can only enforce the
 * fixed ceiling, because a zod number cannot follow a setting; the run service
 * calls this with the value it just read. Bytes are counted as UTF-8, never as
 * characters, so a multi-byte script cannot slip past a character count.
 */
export function assertWorkspaceContextWithinLimit(context: string, limitBytes: number): void {
  const bytes = new TextEncoder().encode(context).byteLength;
  if (bytes <= limitBytes) return;
  throw new BusinessException(
    `Workspace context is ${String(bytes)} bytes; the limit is ${String(limitBytes)} bytes`,
    RUNTIME_V2_WORKSPACE_CONTEXT_TOO_LARGE_CODE,
    HttpStatus.PAYLOAD_TOO_LARGE,
    undefined,
    { bytes, limitBytes },
  );
}
