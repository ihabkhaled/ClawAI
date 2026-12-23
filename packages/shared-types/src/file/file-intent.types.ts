import type { FileAction } from './file-action.enum';
import type { FileDestination } from './file-destination.enum';
import type { FileInputFamily } from './file-input-family.enum';
import type { FileMissing } from './file-missing.enum';
import type { FileOp } from './file-op.types';
import type { FileRefusal } from './file-refusal.enum';

/** Assigned by the server. A model never supplies an id, path or URL. */
export type FileSourceHandle =
  `ATT${number}` | `LINK${number}` | `FILE${number}` | 'PASTE' | 'THREAD';

export type FileAmbiguity = {
  missing: FileMissing;
  /** At most four, likely answer first. */
  choices: string[];
};

/** Which of the user's stored files a search or delete is about. Text, never an id or a path. */
export type FileLibraryQuery = {
  name?: string;
  kind?: FileInputFamily;
  /** ISO dates, both inclusive. */
  createdAfter?: string;
  createdBefore?: string;
};

/** The one intent contract. The existing classifier is extended to fill it; there is no second planner. */
export type FileIntent = {
  action: FileAction;
  sources: FileSourceHandle[];
  /**
   * Lower-case extensions or `same`; `[]` = none or undecided. Strings, so an unsupported ask
   * ("exe") is refused by name instead of being dropped: read with `resolveFileFormat`.
   */
  outputFormats: string[];
  ops: FileOp[];
  /** Edit or convert: what the file says is to change too ("fix the title and lock it"). No operation says it. */
  changesWords?: true;
  /** The model did not say, and the plain words of the message leave something over. */
  mayChangeWords?: true;
  ambiguity: FileAmbiguity | null;
  refusal: FileRefusal | null;
  /** Only for search_files and delete_files that name no listed handle. */
  library?: FileLibraryQuery;
  /** Only for send_file. Always the user's own inbox or drive: no address is ever read from a turn. */
  destination?: FileDestination;
  /** BCP-47 tag of the request, not of the material. */
  language: string;
  /** Only for ask and refuse: short plain text in `language`. */
  reply?: string;
  /** 0 to 1. */
  confidence: number;
};
