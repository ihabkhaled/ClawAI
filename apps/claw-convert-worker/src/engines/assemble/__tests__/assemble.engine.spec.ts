import { assembleSettings, settingValues } from '@claw/shared-convert';
import {
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobResult,
} from '@claw/shared-types';
import { afterEach, describe, expect, it } from 'vitest';

import { testJob } from '../../../core/testing/job.fixture';
import { createAssembleEngine } from '../assemble.engine';

const disposals: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(disposals.splice(0).map((dispose) => dispose()));
});

const clip = { assetId: 'shot1', keepSound: true };
const baseSpec = {
  shape: '16:9',
  height: 720,
  fps: 30,
  clips: [clip],
  captions: [],
  fadeMs: 200,
};

async function jobOf(
  spec: unknown,
  assets: readonly { name: string; format: FileFormat }[] = [],
): Promise<FileJob> {
  const made = await testJob({
    engine: FileEngineId.ASSEMBLE,
    inputs: [
      { format: FileFormat.JSON, content: typeof spec === 'string' ? spec : JSON.stringify(spec) },
      ...assets.map(({ format }) => ({ format, content: 'not media' })),
    ],
    outputFormat: FileFormat.MP4,
  });
  disposals.push(made.dispose);
  const names = ['spec', ...assets.map(({ name }) => name)];
  return { ...made.job, inputs: made.job.inputs.map((input, i) => ({ ...input, name: names[i] })) };
}

function refusal(result: FileJobResult): { code: FileErrorCode; params: unknown } {
  if (result.ok) {
    throw new Error('expected a refusal');
  }
  return { code: result.errorCode, params: result.errorParams };
}

const engine = createAssembleEngine();
const shot = { name: 'shot1', format: FileFormat.MP4 };

describe('supports', () => {
  it('takes the spec, clips and sound into an MP4 and nothing else', () => {
    expect(engine.id).toBe(FileEngineId.ASSEMBLE);
    expect(engine.supports(FileFormat.JSON, null, FileFormat.MP4)).toBe(true);
    expect(engine.supports(FileFormat.MP4, null, FileFormat.MP4)).toBe(true);
    expect(engine.supports(FileFormat.MP3, null, FileFormat.MP4)).toBe(true);
    expect(engine.supports(FileFormat.PNG, null, FileFormat.MP4)).toBe(false);
    expect(engine.supports(FileFormat.MP4, null, FileFormat.WEBM)).toBe(false);
  });
});

describe('a request refused before any encoding', () => {
  it('without a spec', async () => {
    const made = await testJob({
      engine: FileEngineId.ASSEMBLE,
      inputs: [{ format: FileFormat.MP4, content: 'x' }],
      outputFormat: FileFormat.MP4,
    });
    disposals.push(made.dispose);
    expect(refusal(await engine.run(made.job)).code).toBe(FileErrorCode.CONVERSION_FAILED);
  });

  it('with a spec that is not JSON or not the schema', async () => {
    for (const spec of ['{', { ...baseSpec, shape: '4:3' }, { ...baseSpec, extra: true }]) {
      const result = refusal(await engine.run(await jobOf(spec, [shot])));
      expect(result).toEqual({ code: FileErrorCode.CONVERSION_FAILED, params: { check: 'spec' } });
    }
  });

  it('naming an asset that was not sent, or sending one nobody uses', async () => {
    expect(refusal(await engine.run(await jobOf(baseSpec))).code).toBe(
      FileErrorCode.SOURCE_MISSING,
    );
    const extra = { name: 'other', format: FileFormat.MP4 };
    expect(refusal(await engine.run(await jobOf(baseSpec, [shot, extra])))).toEqual({
      code: FileErrorCode.CONVERSION_FAILED,
      params: { check: 'unusedInput' },
    });
  });

  it('above what an admin set, with the number', async () => {
    const fade = refusal(await engine.run(await jobOf({ ...baseSpec, fadeMs: 2000 }, [shot])));
    expect(fade).toEqual({
      code: FileErrorCode.LIMIT_EXCEEDED,
      params: { limit: 'fadeMs', got: 2000, max: 1000 },
    });
    const clips = Array.from({ length: 13 }, () => clip);
    const many = refusal(await engine.run(await jobOf({ ...baseSpec, clips }, [shot])));
    expect(many.params).toEqual({ limit: 'clips', got: 13, max: 12 });
  });

  it('above a lowered setting, because the engine takes what the job carries', async () => {
    const small = createAssembleEngine(
      settingValues(assembleSettings, { 'convert.assemble.maxCaptions': 1 }),
    );
    const captions = [
      { startMs: 0, endMs: 100, text: 'a' },
      { startMs: 100, endMs: 200, text: 'b' },
    ];
    const result = refusal(await small.run(await jobOf({ ...baseSpec, captions }, [shot])));
    expect(result.params).toEqual({ limit: 'captions', got: 2, max: 1 });
  });

  it('when the engine is switched off', async () => {
    const off = createAssembleEngine({ enabled: false });
    expect(refusal(await off.run(await jobOf(baseSpec, [shot]))).code).toBe(
      FileErrorCode.ENGINE_UNAVAILABLE,
    );
  });

  it('above the height or the pixels the job allows', async () => {
    const job = await jobOf({ ...baseSpec, height: 1080 }, [shot]);
    const limited = { ...job, limits: { ...job.limits, maxVideoHeight: 720 } };
    expect(refusal(await engine.run(limited)).params).toEqual({
      limit: 'videoHeight',
      got: 1080,
      max: 720,
    });
  });
});
