import { type FileErrorParams, type FileFormat, type FileLossNote } from '@claw/shared-types';

import { type runNicheBuild } from '../../niche-formats';
import {
  type ProjectIssue,
  type ProjectOptions,
  type ProjectReport,
  type runProjectBuild,
} from '../../project-bundle';
import { type renderVisual } from '../../visuals';

/** What a renderer needs beside `content`. Stored on the job, so a retry runs the same work. */
export type RenderOptions = {
  /** What `content` holds, for a renderer that takes more than one kind. */
  contentFormat?: FileFormat;
  /** One owned file: a document to read or translate, the CSV of a chart, the ZIP of a project. */
  sourceFileId?: string;
  targetLanguage?: string;
  project?: ProjectOptions & { batches: string[] };
};

/** Facts to state beside the file. Codes and numbers only; the client translates them. */
export type RenderInfo = {
  notes?: readonly string[];
  /** The zones named by the `timeZoneUsed` note. */
  timeZones?: readonly string[];
  skippedRows?: number;
  project?: ProjectReport;
  /** Why a project was refused: the files to ask the writer for again. */
  issues?: readonly ProjectIssue[];
};

export type RenderedFile = {
  buffer: Buffer;
  lossNotes?: readonly FileLossNote[];
  info?: RenderInfo;
};

/** An owned file, scanned by file-service when it was stored (rules/73). */
export type SourceFile = { bytes: Buffer; format: FileFormat };

/** The renderers that run outside this thread; a test passes the same build in process. */
export type RenderRunners = {
  niche: typeof runNicheBuild;
  project: typeof runProjectBuild;
  visual: typeof renderVisual;
};

export type GenerationFailure = {
  code: string;
  message: string;
  params?: FileErrorParams;
  info?: RenderInfo;
};
