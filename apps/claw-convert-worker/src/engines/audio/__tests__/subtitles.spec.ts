import { readFile } from 'node:fs/promises';

import { FileEngineId, FileErrorCode, FileFormat } from '@claw/shared-types';

import { testJob } from '../../../core/testing/job.fixture';
import { audioEngine } from '../audio.engine';
import { parseClock, parseCues } from '../subtitle-parse.utility';
import { cpuMs } from '../../../core/__tests__/cpu-time.fixtures';

const disposers: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

async function run(format: FileFormat, content: Buffer | string, outputFormat: FileFormat) {
  const { job, dispose } = await testJob({
    engine: FileEngineId.AUDIO,
    inputs: [{ format, content }],
    outputFormat,
  });
  disposers.push(dispose);
  const result = await audioEngine.run(job);
  return {
    result,
    text: result.ok ? await readFile(result.outputs[0].path, 'utf8') : '',
  };
}

describe('subtitles', () => {
  it('turns a timed transcript in any language into SRT, copying the words', async () => {
    const transcript = '[00:00] مرحبا بكم\n[00:03] こんにちは\nsecond line\n[01:02] Привет';
    const { text } = await run(FileFormat.TXT, transcript, FileFormat.SRT);
    expect(text).toContain('1\n00:00:00,000 --> 00:00:03,000\nمرحبا بكم\n');
    expect(text).toContain('00:00:03,000 --> 00:01:02,000\nこんにちは\nsecond line\n');
    expect(text).toContain('00:01:02,000 --> 00:01:06,000\nПривет\n');
  });

  it('writes VTT from provider segments and SRT from VTT', async () => {
    const json = JSON.stringify({ segments: [{ start: 1.5, end: 2, text: 'a --> b' }] });
    const vtt = await run(FileFormat.JSON, json, FileFormat.VTT);
    expect(vtt.text).toBe('WEBVTT\n\n00:00:01.500 --> 00:00:02.000\na -> b\n');
    const srt = await run(FileFormat.VTT, vtt.text, FileFormat.SRT);
    expect(srt.text).toBe('1\n00:00:01,500 --> 00:00:02,000\na -> b\n');
  });

  it('reads UTF-16 with a byte order mark and returns plain text', async () => {
    const srt = Buffer.from('﻿1\r\n00:00:01,000 --> 00:00:02,000\r\nหวัดดี\r\n', 'utf16le');
    expect((await run(FileFormat.SRT, srt, FileFormat.TXT)).text).toBe('หวัดดี\n');
  });

  it.each([
    ['an untimed transcript', FileFormat.TXT, 'hello, no times here'],
    ['a broken time line', FileFormat.SRT, '1\nxx --> 00:00:02,000\nhi'],
    ['an end before its start', FileFormat.SRT, '00:00:05,000 --> 00:00:02,000\nhi'],
    ['JSON that is not segments', FileFormat.JSON, '{"a":1}'],
    ['deeply broken JSON', FileFormat.JSON, '['.repeat(100_000)],
    ['an empty file', FileFormat.VTT, 'WEBVTT\n'],
  ])('refuses %s', async (_name, format, content) => {
    const { result } = await run(
      format,
      content,
      format === FileFormat.VTT ? FileFormat.SRT : FileFormat.VTT,
    );
    expect(result).toMatchObject({ ok: false, errorCode: FileErrorCode.NO_SUBTITLE_TRACK });
  });

  it('refuses binary bytes and too many lines with the number', async () => {
    const binary = await run(FileFormat.TXT, Buffer.from([0, 1, 2, 0xff]), FileFormat.SRT);
    expect(binary.result).toMatchObject({ errorCode: FileErrorCode.SOURCE_CORRUPT });
    const many = Array.from(
      { length: 5001 },
      (_, i) => `[00:${String(i % 60).padStart(2, '0')}] x`,
    );
    const tooMany = await run(FileFormat.TXT, many.join('\n'), FileFormat.SRT);
    expect(tooMany.result).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'subtitleCues', max: 5000, got: 5001 },
    });
  });

  it('reads VTT markup and entities as words, and escapes them on the way back', async () => {
    const vtt =
      'WEBVTT\n\n00:01.000 --> 00:02.000\n<v Bob>Tom &amp; Jerry</v>\n\n' +
      '00:03.000 --> 00:04.000\n<00:03.500><i.loud>I &lt;3 you</i>\n';
    expect((await run(FileFormat.VTT, vtt, FileFormat.TXT)).text).toBe('Tom & Jerry\nI <3 you\n');
    const srt = await run(FileFormat.VTT, vtt, FileFormat.SRT);
    expect(srt.text).toContain('\nTom & Jerry\n');
    expect(srt.text).toContain('\n<i>I <3 you</i>\n');
    expect(srt.result).toMatchObject({ ok: true, lossNotes: ['formatting'] });
    const back = await run(FileFormat.SRT, srt.text, FileFormat.VTT);
    expect(back.text).toContain('\nTom &amp; Jerry\n');
    expect(back.text).toContain('\n<i>I &lt;3 you</i>\n');
    expect(back.result).not.toHaveProperty('lossNotes');
  });

  it('drops what SRT borrowed from other formats and says so', async () => {
    const srt =
      '1\n00:00:01,000 --> 00:00:02,000\n{\\an8}<font color="red">up</font> <B>here</B>\n';
    const { text, result } = await run(FileFormat.SRT, srt, FileFormat.VTT);
    expect(text).toContain('\nup <b>here</b>\n');
    expect(result).toMatchObject({ lossNotes: ['formatting'] });
    const placed = '1\n00:00:01,000 --> 00:00:02,000 X1:10 X2:20\nhi\n';
    const other = await run(FileFormat.SRT, placed, FileFormat.VTT);
    expect(other.result).toMatchObject({ lossNotes: ['formatting'] });
  });

  it('shows a cue without a length until the next one, never longer than the setting', () => {
    const block = (from: string, to: string): string => `1\n00:00:${from} --> 00:00:${to}\nx\n\n`;
    const near = parseCues(
      block('01,000', '01,000') + block('03,000', '04,000'),
      FileFormat.SRT,
      4,
    );
    expect(near?.map((cue) => cue.endSec)).toEqual([3, 4]);
    const far = parseCues(block('01,000', '01,000') + block('30,000', '30,000'), FileFormat.SRT, 4);
    expect(far?.map((cue) => cue.endSec)).toEqual([5, 34]);
  });

  it('stays quick on a transcript with one stamp and very many lines', () => {
    const started = cpuMs();
    const cues = parseCues(`[00:01]\n${'bc\n'.repeat(300_000)}`, FileFormat.TXT, 4);
    expect(cues?.map(({ text }) => text.length)).toEqual([899_999]);
    expect(cpuMs() - started).toBeLessThan(2000);
  });

  it('stays quick on a hostile line', () => {
    const started = cpuMs();
    expect(parseCues(`[${'1:'.repeat(200_000)}`, FileFormat.TXT, 4)).toBeNull();
    expect(parseClock('1'.repeat(200_000))).toBeNull();
    for (const part of ['<', '<font ', '{\\', '&a', '<a']) {
      const cue = `1\n00:01.000 --> 00:02.000\n${part.repeat(100_000)}\n`;
      expect(parseCues(cue, FileFormat.VTT, 4)).toHaveLength(1);
      expect(parseCues(cue, FileFormat.SRT, 4)).toHaveLength(1);
    }
    expect(cpuMs() - started).toBeLessThan(2000);
  });
});
