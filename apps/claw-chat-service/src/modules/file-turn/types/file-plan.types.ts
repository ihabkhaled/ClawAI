import type { FileAction, FileEngineId, FileMissing } from '@claw/shared-types';

import type { FileLane } from '../enums/file-lane.enum';
import type { FileGenerationKind } from '../enums/file-generation-kind.enum';
import type { FileTurnReplyKey } from './file-turn-reply.types';
import type { FilePlan } from './file-turn.types';

/** A request made exact, or the one thing that is missing, or the type nothing here makes. */
export type FilePlanAnswer =
  | { kind: 'PLAN'; plan: FilePlan }
  | { kind: 'ASK'; key: FileTurnReplyKey; missing: FileMissing }
  | { kind: 'ASK_PASSWORD'; key: 'askNewPassword' | 'askPassword' }
  | { kind: 'UNSUPPORTED'; format: string };

/** Who makes one format, and with what. */
export type FileLaneChoice =
  /** `needsEditPlan`: the change is asked for in words and has to become exact edits first. */
  | { lane: FileLane.TRANSFORM; action: FileAction; engine?: FileEngineId; needsEditPlan?: true }
  | { lane: FileLane.RENDER; kind: FileGenerationKind }
  | { lane: FileLane.WRITE; kind: FileGenerationKind; layoutLost?: true }
  /** `asText`: the text is fetched first and laid out by another renderer. */
  | { lane: FileLane.DELIVER; layoutLost: boolean; asText?: true }
  | { lane: FileLane.SAME }
  | { lane: FileLane.NONE };

/** A lane of the converter. */
export type WorkerLane = Extract<FileLaneChoice, { lane: FileLane.TRANSFORM }>;

/** A lane that makes a file. */
export type MadeLane = Exclude<FileLaneChoice, { lane: FileLane.NONE }>;

/** The engines that are switched on; undefined when nobody could say. */
export type Engines = ReadonlySet<FileEngineId> | undefined;
