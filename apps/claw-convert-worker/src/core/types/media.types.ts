import type { z } from 'zod';

import type { mediaProbeSchema } from '../media/media-probe.schema';
import type { ToolResult } from './process.types';

export type MediaProbe = z.infer<typeof mediaProbeSchema>;

export type TrackKind = 'video' | 'audio';

export type ReadableCopy =
  | { ok: true; path: string; notes: readonly string[] }
  /** The kind of track that was asked for is not in the file, or none of it can be read. */
  | { ok: false; reason: 'nothing' }
  | { ok: false; reason: 'tool'; result: ToolResult };

/** What opening the tracks of one kind one by one found. */
export type ProbedTracks = { readable: number[]; unreadable: number; failed: ToolResult | null };
