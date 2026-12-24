import type { FileCapability } from '../capability.types';
import { FileAction } from '../file-action.enum';
import { FileEngineId } from '../file-engine-id.enum';
import { FileFormat } from '../file-format.enum';
import { workerRows } from './worker-row.utility';

/**
 * The two heavy video engines. They are never picked by a format pair: a person cannot ask for them
 * from a chat message. file-service asks for one by name, with a storyboard it built itself as the
 * one JSON input, and the pictures, clips and sound named by their asset ids beside it.
 */
export const COMPOSE_CAPABILITIES: readonly FileCapability[] = [
  ...workerRows([FileAction.CREATE], {
    engine: FileEngineId.MOTION,
    explicit: true,
    sources: [FileFormat.JSON],
    outputs: [FileFormat.MP4],
    ops: [],
    slice: 'S9',
  }),
  ...workerRows([FileAction.CREATE], {
    engine: FileEngineId.ASSEMBLE,
    explicit: true,
    sources: [FileFormat.JSON],
    outputs: [FileFormat.MP4],
    ops: [],
    slice: 'S10',
  }),
];
