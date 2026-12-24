import { ENGINE_SWITCHES, type SentSettings } from '@claw/shared-convert';
import {
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJobResult,
  type FileOp,
  FileOpType,
  FilePasswordMode,
} from '@claw/shared-types';

import { runEngine } from '../../core/jobs/run-engine.utility';
import { testJob } from '../../core/testing/job.fixture';
import { ENGINE_LOADERS } from '../index';

const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

type Ask = {
  inputs: { format: FileFormat; content: string }[];
  output: FileFormat;
  ops?: readonly FileOp[];
  settings: SentSettings;
};

/** The way a job process runs an engine: by id, with the settings that came in the job header. */
async function ask(engine: FileEngineId, options: Ask): Promise<FileJobResult> {
  const { job, dispose } = await testJob({
    engine,
    inputs: options.inputs,
    outputFormat: options.output,
    ...(options.ops && { ops: options.ops }),
  });
  disposers.push(dispose);
  const { inputs, outputFormat, ops, limits } = job;
  const spec = { engine, inputs, outputFormat, ops, limits, settings: options.settings };
  return runEngine(ENGINE_LOADERS, spec, job.scratchDir, job.signal);
}

const csv = { format: FileFormat.CSV, content: 'a,b\n1,2\n3,4\n' };
const txt = { format: FileFormat.TXT, content: 'hi {{a}}' };
const pdf = { format: FileFormat.PDF, content: '%PDF-1.4' };
const mp3 = { format: FileFormat.MP3, content: 'ID3' };
const png = { format: FileFormat.PNG, content: 'x' };
const docx = { format: FileFormat.DOCX, content: 'PK' };
const off = (id: FileEngineId): SentSettings => ({ [ENGINE_SWITCHES.get(id)?.key ?? '']: false });

describe('what an admin set reaches the engine', () => {
  it.each<[string, FileEngineId, Ask]>([
    [
      'data',
      FileEngineId.DATA,
      { inputs: [csv], output: FileFormat.JSON, settings: off(FileEngineId.DATA) },
    ],
    [
      'archive',
      FileEngineId.ARCHIVE,
      { inputs: [csv], output: FileFormat.ZIP, settings: off(FileEngineId.ARCHIVE) },
    ],
    [
      'image',
      FileEngineId.IMAGE,
      { inputs: [png], output: FileFormat.JPG, settings: off(FileEngineId.IMAGE) },
    ],
    [
      'pdf',
      FileEngineId.PDF,
      { inputs: [pdf], output: FileFormat.PDF, settings: off(FileEngineId.PDF) },
    ],
    [
      'pdf export',
      FileEngineId.PDF,
      { inputs: [pdf], output: FileFormat.PNG, settings: { 'convert.pdf.export.enabled': false } },
    ],
    [
      'pdf password',
      FileEngineId.PDF,
      {
        inputs: [pdf],
        output: FileFormat.PDF,
        ops: [{ type: FileOpType.PASSWORD, mode: FilePasswordMode.ADD, passwordRef: 'r' }],
        settings: { 'convert.pdf.password.enabled': false },
      },
    ],
    [
      'pdf forms',
      FileEngineId.PDF,
      {
        inputs: [pdf, csv],
        output: FileFormat.PDF,
        ops: [{ type: FileOpType.MAIL_MERGE }],
        settings: { 'convert.pdf.forms.enabled': false },
      },
    ],
    [
      'office edit',
      FileEngineId.OFFICE_EDIT,
      { inputs: [docx], output: FileFormat.DOCX, settings: off(FileEngineId.OFFICE_EDIT) },
    ],
    [
      'ocr',
      FileEngineId.OCR,
      { inputs: [png], output: FileFormat.TXT, settings: off(FileEngineId.OCR) },
    ],
    [
      'compare',
      FileEngineId.COMPARE,
      {
        inputs: [txt, txt],
        output: FileFormat.TXT,
        ops: [{ type: FileOpType.COMPARE }],
        settings: off(FileEngineId.COMPARE),
      },
    ],
    [
      'an audio format',
      FileEngineId.AUDIO,
      {
        inputs: [mp3],
        output: FileFormat.WAV,
        settings: { 'convert.audio.wav.enabled': false },
      },
    ],
    [
      'slideshows',
      FileEngineId.VIDEO,
      {
        inputs: [png],
        output: FileFormat.MP4,
        settings: { 'convert.video.slideshow.enabled': false },
      },
    ],
  ])('a switch that is off refuses the job: %s', async (_name, engine, options) => {
    expect(await ask(engine, options)).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.ENGINE_UNAVAILABLE,
    });
  });

  it('applies a lowered number, in the engine and in the readers it borrows', async () => {
    const settings = { 'convert.data.maxRows': 1 };
    const refused = {
      ok: false,
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'rows', max: 1 },
    };
    expect(
      await ask(FileEngineId.DATA, { inputs: [csv], output: FileFormat.JSON, settings }),
    ).toMatchObject(refused);
    expect(
      await ask(FileEngineId.COMPARE, {
        inputs: [csv, csv],
        output: FileFormat.JSON,
        ops: [{ type: FileOpType.COMPARE }],
        settings,
      }),
    ).toMatchObject(refused);
    expect(
      await ask(FileEngineId.MAIL_MERGE, {
        inputs: [txt, csv],
        output: FileFormat.TXT,
        ops: [{ type: FileOpType.MAIL_MERGE }],
        settings,
      }),
    ).toMatchObject(refused);
  });

  it.each([
    ['maxSpeedPercent', 3, { 'convert.video.maxSpeedPercent': 200 }, { got: 300, max: 200 }],
    ['minSpeedPercent', 0.5, { 'convert.video.minSpeedPercent': 80 }, { got: 50, max: 80 }],
  ])('names the video speed passed: %s', async (limit, factor, settings, numbers) => {
    const result = await ask(FileEngineId.VIDEO, {
      inputs: [{ format: FileFormat.MP4, content: 'x' }],
      output: FileFormat.MP4,
      ops: [{ type: FileOpType.SPEED, factor }],
      settings,
    });
    expect(result).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit, ...numbers },
    });
  });

  it('names the number an audio job passed', async () => {
    const result = await ask(FileEngineId.AUDIO, {
      inputs: [mp3],
      output: FileFormat.MP3,
      ops: [{ type: FileOpType.VOLUME, gainDb: 9 }],
      settings: { 'convert.audio.maxGainDb': 3 },
    });
    expect(result).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'maxGainDb', max: 3 },
    });
  });
});
