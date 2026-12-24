import type { AnySettingDefinition } from '@claw/shared-settings';
import {
  FILE_CAPABILITY_MATRIX,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  FileOwnerService,
} from '@claw/shared-types';

import { enabledEngines, jobHeaderSchema, prepareJob, type SettingsSource } from '..';

function source(changed: Readonly<Record<string, number | boolean>> = {}): SettingsSource {
  const byKey = new Map(Object.entries(changed));
  return {
    get: (definition) =>
      (byKey.get(definition.key) ?? (definition as AnySettingDefinition).default) as never,
  };
}

const request = {
  engine: FileEngineId.AUDIO,
  outputFormat: FileFormat.MP3,
  ops: [],
  inputs: [{ format: FileFormat.WAV, bytes: 100, name: 'اجتماع.wav' }],
};

describe('prepareJob', () => {
  it('builds a header the worker accepts, with what an admin set', () => {
    const job = prepareJob(request, source({ 'convert.audio.maxGainDb': 5 }));
    expect(job.ok).toBe(true);
    const header = job.ok ? jobHeaderSchema.parse(job.header) : null;
    expect(header?.settings).toMatchObject({ 'convert.audio.maxGainDb': 5 });
    expect(header?.inputs[0]?.name).toBe('اجتماع.wav');
    expect(header?.queue.concurrency).toBe(1);
  });

  it.each(Object.values(FileEngineId).filter((engine) => enabledEngines(source()).has(engine)))(
    'keeps the header of %s inside the protocol bounds',
    (engine) => {
      const job = prepareJob({ ...request, engine }, source());
      expect(job.ok && jobHeaderSchema.safeParse(job.header).success).toBe(true);
    },
  );

  it.each([
    ['the worker', 'convert.enabled'],
    ['the engine', 'convert.audio.enabled'],
  ])('sends nothing when %s is switched off', (_name, key) => {
    expect(prepareJob(request, source({ [key]: false }))).toEqual({
      ok: false,
      errorCode: FileErrorCode.ENGINE_UNAVAILABLE,
    });
    expect(enabledEngines(source({ [key]: false })).has(FileEngineId.AUDIO)).toBe(false);
  });

  it('refuses too many files or bytes with the numbers', () => {
    const many = { ...request, inputs: Array.from({ length: 21 }, () => request.inputs[0]) };
    expect(prepareJob(many as typeof request, source())).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'inputFiles', got: 21, max: 20 },
    });
    const big = { ...request, inputs: [{ format: FileFormat.WAV, bytes: 1e9 }] };
    expect(prepareJob(big, source())).toMatchObject({ errorParams: { limit: 'inputBytes' } });
  });

  it('reads at most the OCR page count for a scan', () => {
    const job = prepareJob({ ...request, engine: FileEngineId.OCR }, source());
    expect(job.ok && job.header.limits.maxPages).toBe(20);
  });

  describe('a job that draws an SVG', () => {
    const drawing = (formats: FileFormat[], outputFormat = FileFormat.PNG) => ({
      ...request,
      engine: FileEngineId.IMAGE,
      outputFormat,
      inputs: formats.map((format) => ({ format, bytes: 100 })),
    });
    const timeoutOf = (...args: Parameters<typeof prepareJob>): number | undefined => {
      const job = prepareJob(...args);
      return job.ok ? job.header.limits.timeoutMs : undefined;
    };

    it.each([FileFormat.PNG, FileFormat.PDF, FileFormat.SVG])('has its own time to %s', (to) => {
      expect(timeoutOf(drawing([FileFormat.JPG, FileFormat.SVG], to), source())).toBe(40_000);
      expect(timeoutOf(drawing([FileFormat.JPG], to), source())).toBe(120_000);
    });

    it('takes what an admin set, never more than any job may take', () => {
      const set = source({ 'convert.image.svgTimeoutMs': 8000 });
      expect(timeoutOf(drawing([FileFormat.SVG]), set)).toBe(8000);
      const short = source({ 'convert.timeoutMs': 3000 });
      expect(timeoutOf(drawing([FileFormat.SVG]), short)).toBe(3000);
    });

    it('is always one of the image engine: the only other one that takes an SVG packs it', () => {
      const engines = FILE_CAPABILITY_MATRIX.filter(
        (row) =>
          row.owner === FileOwnerService.CONVERT_WORKER && row.sources?.includes(FileFormat.SVG),
      ).map((row) => row.engine);
      expect([...new Set(engines)].sort()).toEqual([FileEngineId.ARCHIVE, FileEngineId.IMAGE]);
    });
  });
});

describe('jobHeaderSchema', () => {
  const job = prepareJob(request, source());
  const header = job.ok ? job.header : null;

  it.each([
    ['an unknown field', { path: '/etc/passwd' }],
    ['a locale that is not a tag', { locale: '../../x' }],
    ['text as a setting', { settings: { 'convert.audio.maxGainDb': 'x' } }],
    [
      'endless settings',
      { settings: Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`k${String(i)}`, 1])) },
    ],
    ['an endless name', { inputs: [{ format: 'wav', bytes: 1, name: 'x'.repeat(300) }] }],
  ])('refuses %s', (_name, patch) => {
    expect(jobHeaderSchema.safeParse({ ...header, ...patch }).success).toBe(false);
  });
});
