import type { FileFormat, FileInputFamily } from '@claw/shared-types';

import {
  FAMILY_BY_FORMAT,
  MIME_BY_FORMAT,
  UNKNOWN_MIME,
} from '../constants/file-transform.constants';

/** The type a file of this format is checked, stored and downloaded as. */
export function formatMime(format: FileFormat): string {
  return MIME_BY_FORMAT.get(format) ?? UNKNOWN_MIME;
}

export function formatFamily(format: FileFormat): FileInputFamily | undefined {
  return FAMILY_BY_FORMAT.get(format);
}
