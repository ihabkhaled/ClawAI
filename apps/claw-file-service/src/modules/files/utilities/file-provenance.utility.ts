import { createHash } from 'node:crypto';

import { FileOrigin, type FileProvenance } from '@claw/shared-types';

import { fileProvenanceSchema } from '../dto/file-provenance.dto';

/**
 * Where a stored file came from. A row without the column is an ordinary upload; a value that cannot
 * be read is treated as the strictest origin, so damage never frees a restricted file.
 */
export function readProvenance(value: unknown): FileProvenance {
  if (value === null || value === undefined) {
    return { origin: FileOrigin.UPLOAD };
  }
  const parsed = fileProvenanceSchema.safeParse(value);
  return parsed.success ? parsed.data : { origin: FileOrigin.PLATFORM };
}

/** What a new row made from a stored one keeps: nothing for an ordinary upload. */
export function provenanceToKeep(value: unknown): FileProvenance | undefined {
  return value === null || value === undefined ? undefined : readProvenance(value);
}

/** The origin of bytes read from an address. The address itself is never kept: it can be a secret. */
export function linkProvenance(address: string): FileProvenance {
  return {
    origin: FileOrigin.LINK,
    sourceHash: createHash('sha256').update(address).digest('hex'),
  };
}
