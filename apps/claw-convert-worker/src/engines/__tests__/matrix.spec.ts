import {
  FILE_CAPABILITY_MATRIX,
  type FileCapability,
  type FileEngine,
  FileEngineId,
  FileFormat,
  type FileOp,
  FileOpType,
  FileOwnerService,
} from '@claw/shared-types';

import { ENGINE_LOADERS } from '../index';

const ROWS = FILE_CAPABILITY_MATRIX.filter((row) => row.owner === FileOwnerService.CONVERT_WORKER);
const FORMATS = Object.values(FileFormat);
const OPS = Object.values(FileOpType);

const SOUND: ReadonlySet<FileFormat> = new Set([
  FileFormat.MP3,
  FileFormat.WAV,
  FileFormat.M4A,
  FileFormat.OGG,
  FileFormat.OPUS,
  FileFormat.FLAC,
]);

/** Second inputs of a job: a plan, form values, subtitles or a sound file beside the real source. */
const COMPANIONS: Readonly<Partial<Record<FileEngineId, readonly FileFormat[]>>> = {
  // A storyboard or a join plan is the one real source; its pictures, clips and sound ride beside it.
  [FileEngineId.MOTION]: [
    FileFormat.PNG,
    FileFormat.JPG,
    FileFormat.WEBP,
    FileFormat.MP4,
    FileFormat.MOV,
    FileFormat.MKV,
    FileFormat.WEBM,
    ...SOUND,
  ],
  [FileEngineId.ASSEMBLE]: [
    FileFormat.MP4,
    FileFormat.MOV,
    FileFormat.MKV,
    FileFormat.WEBM,
    FileFormat.AVI,
    FileFormat.MPG,
    FileFormat.OGV,
    FileFormat.GIF,
    ...SOUND,
  ],
  [FileEngineId.OFFICE_EDIT]: [FileFormat.JSON],
  [FileEngineId.PDF]: [FileFormat.JSON, FileFormat.CSV],
  // Pictures alone are a slideshow, which the forward check covers; among clips any video op goes.
  [FileEngineId.VIDEO]: [
    FileFormat.PNG,
    FileFormat.JPG,
    FileFormat.WEBP,
    FileFormat.TIFF,
    FileFormat.SRT,
    FileFormat.VTT,
    ...SOUND,
  ],
};

/** `supports` reads the type of an op and nothing else. */
const opOf = (type: FileOpType | null): FileOp | null =>
  type === null ? null : ({ type } as FileOp);

const engines = new Map<FileEngineId, FileEngine>();
beforeAll(async () => {
  for (const [id, load] of ENGINE_LOADERS) {
    engines.set(id, await load({}));
  }
});

function engineOf(id: FileEngineId): FileEngine {
  const engine = engines.get(id);
  if (engine === undefined) {
    throw new Error(`no engine ${id}`);
  }
  return engine;
}

function runs(
  row: FileCapability,
  source: FileFormat,
  op: FileOpType | null,
  output: FileFormat,
): boolean {
  return (
    row.sources?.includes(source) === true &&
    row.outputs.includes(output) &&
    (op === null ? row.requiresOp === undefined : row.ops?.includes(op) === true)
  );
}

describe('engine registry', () => {
  it('holds exactly the engines the matrix sends to this worker, each under its own id', () => {
    expect([...ENGINE_LOADERS.keys()].sort()).toEqual(
      [...new Set(ROWS.map((row) => row.engine))].sort(),
    );
    for (const [id, engine] of engines) {
      expect(engine.id).toBe(id);
    }
  });

  it('can run every promise the matrix makes', () => {
    const broken: string[] = [];
    for (const row of ROWS) {
      const engine = engineOf(row.engine);
      const ops = [...(row.requiresOp === undefined ? [null] : []), ...(row.ops ?? [])];
      for (const source of row.sources ?? FORMATS) {
        for (const output of row.outputs) {
          for (const op of ops) {
            // Copying a file to its own format with nothing to do is no conversion.
            const isIdle = op === null && source === output;
            if (!isIdle && !engine.supports(source, opOf(op), output)) {
              broken.push(`${row.engine}: ${source} -${op ?? 'none'}-> ${output}`);
            }
          }
        }
      }
    }
    expect(broken).toEqual([]);
  });

  it('has a row for everything an engine does', () => {
    const missing: string[] = [];
    for (const [id, engine] of engines) {
      const own = ROWS.filter((row) => row.engine === id);
      const sources = FORMATS.filter((format) => COMPANIONS[id]?.includes(format) !== true);
      for (const source of sources) {
        for (const output of FORMATS) {
          for (const op of [null, ...OPS]) {
            const isPromised = own.some((row) => runs(row, source, op, output));
            // The video engine can also hand out the sound; the audio engine is the one that is asked.
            const isSound = id === FileEngineId.VIDEO && SOUND.has(output);
            if (engine.supports(source, opOf(op), output) && !isPromised && !isSound) {
              missing.push(`${id}: ${source} -${op ?? 'none'}-> ${output}`);
            }
          }
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
