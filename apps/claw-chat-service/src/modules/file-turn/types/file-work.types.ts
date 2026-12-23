import type { FileFormat, FileOp } from '@claw/shared-types';

import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';
import type { FileGenerationKind } from '../enums/file-generation-kind.enum';

/** What the writer lane has to make. Absent on a turn: the lane reads the format from the message. */
export type FileWork = {
  /** Upper case, as file-generation-service names it. */
  format: string;
  kind: FileGenerationKind;
  /** The written JSON is only the way there: the converter makes this type from it. */
  convertTo?: FileFormat;
  /** The type of the text the writer hands over; absent for a normal document. */
  contentFormat?: 'json' | 'md' | 'srt' | 'vtt' | 'txt';
  /** A stored file the renderer reads next to the written text (a CSV for a chart, a project ZIP). */
  sourceFileId?: string;
  /** Extra direction for the writer: what the source is and what to do with it. */
  instruction?: string;
  /** The user's words when they are not the latest message (a resumed question). */
  request: string;
  locale: ConfirmationLocale;
  /** Said under the file: defaults taken, formats left for later. */
  notes: string[];
  /** Slot number of this file within the turn. */
  operationIndex: number;
  /** Files this one is a whole new version of: when one reached the writer cut, no file is made. */
  wholeSources?: string[];
  /** The name of the one file this is a new version of; its own title names anything else. */
  filename?: string;
  /** What the converter does to the written file before anyone gets it. */
  finish?: FileFinish;
};

/** Held in memory only: `secrets` has password values and is never logged, stored or shown. */
export type FileFinish = { ops: FileOp[]; secrets?: Record<string, string> };

/** The plan of a project answer and the files that came with it. */
export type ProjectDraft = { manifest: string; files: string[]; batch: string };
