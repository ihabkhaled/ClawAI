import type { FileOrigin } from './file-origin.enum';

export type FileProvenance = {
  origin: FileOrigin;
  /** Platform name, for `platform` only. */
  platform?: string;
  /** Hash of the source address, never the address itself. */
  sourceHash?: string;
};
