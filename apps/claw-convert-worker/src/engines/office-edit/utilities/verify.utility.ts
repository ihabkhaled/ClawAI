import { FileErrorCode, type FileFormat } from '@claw/shared-types';
import { XMLValidator } from 'fast-xml-parser';

import { OfficeEditError } from '../errors/office-edit.error';
import type { OfficePackage, PackageBounds } from '../types/office-edit.types';
import { assertEditable, readPackage } from './package.utility';

function failed(check: string): OfficeEditError {
  return new OfficeEditError(FileErrorCode.VERIFY_FAILED, null, { check });
}

/**
 * Reopens the written file: every part must be there byte for byte, and every part the edit changed
 * must satisfy a second XML parser (not the one that wrote it).
 */
export async function verifyPackage(
  output: Buffer,
  expected: OfficePackage,
  original: OfficePackage,
  format: FileFormat,
  bounds: PackageBounds,
): Promise<void> {
  assertEditable(await verifyParts(output, expected, original, bounds), format);
}

/** The same for any package this engine writes; `original` holds the parts that are not new XML. */
export async function verifyParts(
  output: Buffer,
  expected: OfficePackage,
  original: OfficePackage,
  bounds: PackageBounds,
): Promise<OfficePackage> {
  const reopened = await readPackage(output, bounds).catch(() => {
    throw failed('reopen');
  });
  if (reopened.size !== expected.size) {
    throw failed('parts');
  }
  for (const [name, bytes] of expected) {
    if (reopened.get(name)?.equals(bytes) !== true) {
      throw failed('parts');
    }
    const isChanged = original.get(name)?.equals(bytes) !== true;
    if (isChanged && XMLValidator.validate(bytes.toString('utf8')) !== true) {
      throw failed('xml');
    }
  }
  return reopened;
}
