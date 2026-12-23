import { describe, expect, it } from 'vitest';
import {
  FILE_CAPABILITY_MATRIX,
  FILE_FORMAT_FAMILY,
  FILE_REFUSAL_ERROR_CODE,
  FileAction,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  FileInputFamily,
  FileOpType,
  FileOrigin,
  FileOwnerService,
  FilePlanGate,
  FileRefusal,
  findFileCapability,
  inheritProvenance,
  resolveFileFormat,
  supportedOutputFormats,
} from '..';

describe('resolveFileFormat', () => {
  it.each([
    ['pdf', FileFormat.PDF],
    [' .JPEG ', FileFormat.JPG],
    ['yml', FileFormat.YAML],
    ['tgz', FileFormat.TAR_GZ],
  ])('reads %s', (value, expected) => {
    expect(resolveFileFormat(value)).toBe(expected);
  });

  it.each(['', 'exe', 'apk', 'same', 'none', '../pdf', 'pdf;rm -rf', 'constructor', '__proto__'])(
    'refuses %j',
    (value) => {
      expect(resolveFileFormat(value)).toBeNull();
    },
  );
});

describe('capability matrix', () => {
  it('gives every format a family and every refusal a code', () => {
    for (const format of Object.values(FileFormat)) {
      expect(FILE_FORMAT_FAMILY[format]).toBeDefined();
    }
    for (const refusal of Object.values(FileRefusal)) {
      expect(Object.values(FileErrorCode)).toContain(FILE_REFUSAL_ERROR_CODE[refusal]);
    }
  });

  it('never writes RAR', () => {
    const writers = FILE_CAPABILITY_MATRIX.filter(
      (row) => row.action !== FileAction.FETCH && row.outputs.includes(FileFormat.RAR),
    );
    expect(writers).toEqual([]);
  });

  it('never gives ask, refuse or answer_only a row', () => {
    const silent = [FileAction.ASK, FileAction.REFUSE, FileAction.ANSWER_ONLY];
    expect(FILE_CAPABILITY_MATRIX.filter((row) => silent.includes(row.action))).toEqual([]);
  });

  it('spends the generation allowance only on create', () => {
    const paid = FILE_CAPABILITY_MATRIX.filter(
      (row) => row.planGate === FilePlanGate.FILE_GENERATION,
    );
    expect(paid.every((row) => row.action === FileAction.CREATE)).toBe(true);
  });

  it('routes a video to mp3 to the deterministic audio engine', () => {
    const row = findFileCapability({
      input: FileInputFamily.VIDEO,
      action: FileAction.CONVERT,
      output: FileFormat.MP3,
    });
    expect(row).toMatchObject({
      engine: FileEngineId.AUDIO,
      planGate: FilePlanGate.FILE_TRANSFORM,
    });
  });

  it('charges platform media apart from the daily file slot', () => {
    const row = findFileCapability({
      input: FileInputFamily.PLATFORM_LINK,
      action: FileAction.FETCH,
      output: FileFormat.MP4,
    });
    expect(row?.planGate).toBe(FilePlanGate.PLATFORM_MEDIA);
  });

  it('refuses an unlisted pair and offers what exists', () => {
    const query = {
      input: FileInputFamily.AUDIO,
      action: FileAction.CONVERT,
      output: FileFormat.PDF,
    };
    expect(findFileCapability(query)).toBeNull();
    expect(supportedOutputFormats(query.input, query.action)).toContain(FileFormat.MP3);
  });

  it('refuses when the engine is not enabled', () => {
    const none = new Set<FileEngineId>();
    const query = {
      input: FileInputFamily.PDF,
      action: FileAction.EDIT,
      output: FileFormat.PDF,
    };
    expect(findFileCapability(query)?.engine).toBe(FileEngineId.PDF);
    expect(findFileCapability(query, none)).toBeNull();
    expect(supportedOutputFormats(query.input, query.action, none)).toEqual([]);
  });

  it('names a source, an op or an engine to reach the narrow rows', () => {
    const engineOf = (query: Parameters<typeof findFileCapability>[0]) =>
      findFileCapability(query)?.engine ?? null;
    const sheet = {
      input: FileInputFamily.SPREADSHEET,
      action: FileAction.EDIT,
      output: FileFormat.XLSX,
    };
    expect(engineOf({ ...sheet, source: FileFormat.XLSX })).toBe(FileEngineId.OFFICE_EDIT);
    expect(engineOf({ ...sheet, ops: [FileOpType.FILTER] })).toBe(FileEngineId.DATA);
    expect(engineOf({ ...sheet, source: FileFormat.XLS })).toBeNull();
    expect(engineOf({ ...sheet, ops: [FileOpType.COMPARE] })).toBe(FileEngineId.COMPARE);
    expect(engineOf({ ...sheet, ops: [FileOpType.TRANSLATE] })).toBe(FileEngineId.TRANSLATE);
    const scan = {
      input: FileInputFamily.PDF,
      action: FileAction.CONVERT,
      output: FileFormat.TXT,
    };
    expect(engineOf(scan)).toBe(FileEngineId.PDF);
    expect(engineOf({ ...scan, engine: FileEngineId.OCR })).toBe(FileEngineId.OCR);
    expect(engineOf({ ...scan, ops: [FileOpType.TRIM] })).toBeNull();
  });

  it('never turns text into a QR code unless the image engine is asked by name', () => {
    const query = {
      input: FileInputFamily.TEXT,
      action: FileAction.CONVERT,
      output: FileFormat.PNG,
      source: FileFormat.TXT,
    };
    expect(findFileCapability(query)).toBeNull();
    expect(supportedOutputFormats(query.input, query.action)).not.toContain(FileFormat.PNG);
    expect(findFileCapability({ ...query, engine: FileEngineId.IMAGE })?.engine).toBe(
      FileEngineId.IMAGE,
    );
  });

  it('names the exact sources of every row that decodes a file', () => {
    const rows = FILE_CAPABILITY_MATRIX.filter(
      (row) => row.owner === FileOwnerService.CONVERT_WORKER,
    );
    for (const row of rows) {
      expect(row.sources?.length, row.engine).toBeGreaterThan(0);
      expect(row.ops, row.engine).toBeDefined();
    }
  });
});

describe('inheritProvenance', () => {
  it('keeps the strictest origin, so a copy never launders a link', () => {
    const upload = { origin: FileOrigin.UPLOAD };
    const link = { origin: FileOrigin.LINK, sourceHash: 'h' };
    const platform = { origin: FileOrigin.PLATFORM, platform: 'youtube' };
    expect(inheritProvenance([upload, link])).toEqual(link);
    expect(inheritProvenance([link, platform, upload])).toEqual(platform);
    expect(inheritProvenance([])).toBeNull();
  });
});
