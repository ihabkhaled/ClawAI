import type { FeatureReleaseReason } from '@claw/shared-entitlements';
import type {
  FileAction,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  FileOcrReport,
  FileOp,
  FileOpType,
} from '@claw/shared-types';

import type { FileRenderClient } from '../../chat-messages/clients/file-render.client';
import type { FileHold, FileSlot } from '../../chat-messages/types/file-render.types';
import type { FileContentCandidate, WriterJob } from '../../chat-messages/types/file-writer.types';
import type { WorkbookCells } from '../../chat-messages/types/workbook-cells.types';
import type { FileLibraryClient } from '../clients/file-library.client';
import type { FileTransformClient } from '../clients/file-transform.client';
import type { RenderedFileClient } from '../clients/rendered-file.client';
import type { FileLaneChoice, MadeLane } from './file-plan.types';
import type { FileTransformResult } from './file-transform.types';
import type { FileWork } from './file-work.types';
import type { FilePlan, FileRef, FileTurn, FileTurnOutcome } from './file-turn.types';

/** What one output format is wanted for: the same question for every lane. */
export type LaneAsk = {
  action: FileAction;
  sources: readonly FileRef[];
  format: FileFormat;
  ops: readonly FileOp[];
  rewords?: true;
  searchable?: true;
};

/** A lane that could make the format, asked with which of the operations. */
export type LaneOffer = {
  /** The lane carrying out exactly these on every source, or null when it cannot. */
  choose: (ops: readonly FileOp[]) => FileLaneChoice | null;
  /** The text is laid out as a new file: nothing hidden in the old one comes along. */
  relays?: true;
  /** A model reads the sources: what a program can do to them first, it does. */
  written?: true;
};

/** One job of the converter. */
export type WorkerJob = {
  action: FileAction;
  engine?: FileEngineId;
  ops: FileOp[];
  output: FileFormat;
};

/** Some of the sources, on their way to one type. */
export type FilePart = {
  sources: FileRef[];
  /** Done to the stored sources first: each in its own type, unless `output` names one for all. */
  before: { action: FileAction; ops: FileOp[]; output?: FileFormat } | null;
  choice: MadeLane;
  /** What the lane itself carries out. */
  ops: FileOp[];
  output: FileFormat;
  /** A change asked for in words: made in the source's own type before anything else. */
  edit?: true;
  /** Every source's text in one file, in order. */
  joins?: true;
};

/** How one file is made: the parts, then one last job on what they gave. */
export type FileRoute = {
  format: FileFormat;
  parts: FilePart[];
  finish: WorkerJob | null;
};

/** The way found for one file, or the operations that have no place in any. */
export type Placed = { route: FileRoute } | { blocked: FileOpType[] };

/** The files of one asked type, and what cannot be made of it. */
export type RouteAnswer = {
  routes: FileRoute[];
  /** Sources nothing here turns into this type. */
  left: FileRef[];
  /** Operations nothing here can do on the way to it. */
  blocked: FileOpType[];
};

export type RoutesAsk = Pick<FilePlan, 'ops' | 'sources' | 'rewords' | 'searchable'> & {
  action: FileAction;
  format: FileFormat;
};

export type FileFailure = Extract<FileTransformResult, { ok: false }>;

/** One route on its way through its steps, under one allowance slot. */
export type RouteRun = {
  turn: FileTurn;
  route: FileRoute;
  hold: FileHold;
  /** The number of the held slot: the job that uses it up is named by it. */
  slot: FileSlot;
  /** True once another service answers for the slot. */
  passedOn: boolean;
  /** Why the slot comes back when it is not a failed file. */
  refused?: FeatureReleaseReason | undefined;
  /** The next free number for a job of this turn: a repeat of the turn names the same jobs. */
  slots: SlotCounter;
  /** Files made on the way, by id. */
  made: string[];
  notes: string[];
  /** How a scan or a photo was read on the way: the file made of it is no surer. */
  ocr?: Partial<FileOcrReport> | undefined;
  writer: FileContentCandidate | undefined;
};

export type SlotCounter = { next: number };

export type StepAnswer =
  | {
      state: 'FILES';
      refs: FileRef[];
      results: FileTransformResult[];
      /** What the user has to be told about the way here. */
      notes?: string[];
      /** The text of a source was longer than what could be read of it. */
      cut?: boolean;
    }
  | { state: 'FAILED'; result: FileFailure; name: string }
  /** The change asked for in words is one only a writer can make. */
  | { state: 'REWRITE' }
  /** The turn is answered another way: a limit, a question, a file still being laid out. */
  | { state: 'ANSWERED'; outcome: FileTurnOutcome };

/** What a turn's files came to. `locked`: every file failed on its password alone. */
export type MadeAnswer = { outcome: FileTurnOutcome } | { locked: FileErrorCode };

/** What the files of one turn have come to so far. */
export type Making = {
  results: FileTransformResult[];
  notes: string[];
  /** Words to change that only a writer can put back into the file. */
  toWrite: FileRoute[];
  answered?: FileTurnOutcome;
  /** A change could not be planned: nothing was changed. */
  badEdit: boolean;
};

export type WordsAnswer =
  { state: 'READ'; refs: FileRef[]; cut: boolean } | { state: 'NOT_READ'; answer: StepAnswer };

export type RenderedFile =
  | { ok: true; fileId: string; filename: string; mimeType: string; sizeBytes: number }
  | { ok: false; errorCode: FileErrorCode; errorParams?: Record<string, string | number> };

/** One change of an Office file as a planner wrote it; the engine checks every key. */
export type PlannedOperation = Record<string, unknown>;

/** A row (a number) or column (its letters) about to go, and what stands in it. */
export type RemovedLine = { line: number | string; words: string };

/** Deletions as the engine takes them, and what stood in each deleted row or column. */
export type DeletedLines = { operations: PlannedOperation[]; removed: RemovedLine[] };

/** Exact edits of a table or an Office file, or the finding that only another type is asked for. */
export type EditPlan =
  /** `removed` is what stood in each deleted row or column, for the reply. */
  | { kind: 'OFFICE'; content: string; removed?: RemovedLine[] }
  | { kind: 'OPS'; ops: FileOp[] }
  | { kind: 'TEXT'; content: string }
  | { kind: 'ONLY_CONVERT' }
  /** The words change and no program can do it: a writer has to. */
  | { kind: 'REWRITE' };

/** One request for exact edits, as a planner model gets it. */
export type EditQuestion = {
  request: string;
  /** The type of the file as it is, and the one it ends up in. */
  format: FileFormat;
  target: FileFormat;
  /** What a program does to it besides, so the planner leaves that alone. */
  others: readonly FileOp[];
  text: string;
  /** The cells of a workbook by address; without them its plain text has to do. */
  cells?: WorkbookCells;
  maxChars: number;
};

/** What the planner model is sent, and how its answer is read. */
export type PlannerPrompt<Answer = EditPlan> = {
  prompt: string;
  parse: (raw: string) => Answer | null;
};

/** A written file whose converter had ended when the first run of its turn died. */
export type FinishedBefore = Pick<WriterJob, 'slot' | 'startTime'> & { work: FileWork };

/** The services a written text goes through before it is the file that was asked for. */
export type WrittenFileServices = {
  transforms: Pick<FileTransformClient, 'run' | 'finished'>;
  renderer: Pick<FileRenderClient, 'generate'>;
  rendered: Pick<RenderedFileClient, 'wait'>;
  library: Pick<FileLibraryClient, 'preview' | 'confirm'>;
};
