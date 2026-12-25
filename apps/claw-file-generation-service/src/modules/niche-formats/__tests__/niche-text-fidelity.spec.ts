import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';

import { FileFormat } from '@claw/shared-types';

import { NicheReason } from '../enums/niche.enums';
import { defaultNicheSettings } from './support-niche-settings';
import { buildFromSpec } from '../utilities/niche-build.utility';
import { zipDocumentText } from '../utilities/office-text.utility';
import { rtfToText } from '../utilities/rtf.utility';
import { convertCues, cueText } from '../utilities/subtitle.utility';
import { cpuMs } from '../../../common/utilities/__tests__/cpu-time.fixtures';

const settings = defaultNicheSettings();
const bounds = {
  maxEntries: settings.maxArchiveEntries,
  maxUnpackedBytes: settings.maxUnpackedBytes,
};

async function zipped(path: string, content: string): Promise<Buffer> {
  return new JSZip()
    .file(path, content)
    .generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

const word = async (body: string): Promise<string> =>
  zipDocumentText(
    await zipped(
      'word/document.xml',
      `<w:document xmlns:w="urn:w" xmlns:mc="urn:mc" xmlns:wps="urn:wps"><w:body>${body}</w:body></w:document>`,
    ),
    'docx',
    bounds,
  );

const box = '<w:txbxContent><w:p><w:r><w:t>BOX</w:t></w:r></w:p></w:txbxContent>';

describe('docx text', () => {
  it('reads nested paragraphs once, in linear time', async () => {
    const runs = '<w:r><w:t>0123456789</w:t></w:r>'.repeat(20_000);
    const body = `${'<w:p>'.repeat(400)}${runs}${'</w:p>'.repeat(400)}`;
    const started = cpuMs();
    const text = await word(body);
    expect(text.trim()).toHaveLength(200_000);
    expect(cpuMs() - started).toBeLessThan(4000);
  });

  it('reads a text box once, on its own line', async () => {
    const text = await word(
      `<w:p><w:r><w:t>Body</w:t></w:r><w:r><mc:AlternateContent><mc:Choice Requires="wps">${box}</mc:Choice>` +
        `<mc:Fallback><w:pict>${box}</w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>` +
        '<w:p><w:r><w:t>Next</w:t></w:r></w:p>',
    );
    expect(text).toBe('Body\nBOX\nNext');
  });

  it('keeps tabs and breaks of the text but not tab stops of the layout', async () => {
    const text = await word(
      '<w:p><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t><w:br/><w:t>c</w:t></w:r></w:p>',
    );
    expect(text).toBe('a\tb\nc');
  });

  it.each([
    ['space counts', '<text:p>', '<text:s text:c="1000"/>'.repeat(5000), '</text:p>'],
    [
      'nested bodies',
      '<office:body>'.repeat(300),
      `<text:p>${'x'.repeat(20_000)}</text:p>`,
      '</office:body>'.repeat(300),
    ],
  ])('keeps the text of an odt within its limit: %s', async (_name, open, content, close) => {
    const bytes = await zipped(
      'content.xml',
      `<office:document-content xmlns:office="urn:o" xmlns:text="urn:t"><office:body>${open}${content}${close}</office:body></office:document-content>`,
    );
    const text = await zipDocumentText(bytes, 'odt', { ...bounds, maxUnpackedBytes: 1_048_576 })
      .then((value) => value.length)
      .catch((error: unknown) => (error as { params: { limit: number } }).params.limit);
    expect(text).toBeLessThanOrEqual(1_048_576);
  });
});

const calendar = async (event: object): Promise<string> => {
  const spec = JSON.stringify({
    events: [{ title: 'Standup', start: '2026-01-05T09:00', timeZone: 'Europe/Paris', ...event }],
  });
  return (await buildFromSpec(FileFormat.ICS, spec, settings)).bytes.toString('utf8');
};

describe('content specs', () => {
  it('ends a series and sets a reminder when asked', async () => {
    const ics = await calendar({
      recurrence: { frequency: 'WEEKLY', until: '2026-06-30' },
      reminderMinutes: 10,
    });
    expect(ics).toContain('RRULE:FREQ=WEEKLY;UNTIL=20260630T215959Z');
    expect(ics).toContain(
      'BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:Standup\r\nTRIGGER:-PT10M',
    );
  });

  it('ends an all-day series on a date', async () => {
    const ics = await calendar({
      start: '2026-01-05',
      timeZone: undefined,
      recurrence: { frequency: 'DAILY', until: '2026-01-09' },
    });
    expect(ics).toContain('RRULE:FREQ=DAILY;UNTIL=20260109\r\n');
  });

  it.each([
    [{ recurrence: { frequency: 'WEEKLY', until: '2026-06-30', count: 3 } }],
    [{ recurrence: { frequency: 'WEEKLY', until: '2025-06-30' } }],
    [{ recurrence: { frequency: 'WEEKLY', endsOn: '2026-06-30' } }],
    [{ attendees: ['x@example.com'] }],
  ])('refuses %j instead of dropping it', async (event) => {
    await expect(calendar(event)).rejects.toMatchObject({
      params: { reason: NicheReason.INVALID_SPEC },
    });
  });

  it.each<[FileFormat, object]>([
    [FileFormat.VCF, { contacts: [{ fullName: 'x', birthday: '1990-01-01' }] }],
    [FileFormat.SRT, { cues: [{ startMs: 0, endMs: 1, text: 'x', style: 'bold' }] }],
    [FileFormat.EPUB, { title: 't', cover: 'x', chapters: [{ title: 'a', markdown: 'b' }] }],
    [FileFormat.RTF, { text: 'x', font: 'Arial' }],
    [FileFormat.TEX, { blocks: [{ kind: 'paragraph', text: 'x', bold: true }] }],
    [
      FileFormat.STL,
      { bodies: [{ kind: 'cylinder', at: [0, 0, 0], radius: 5, height: 5, hole: 2 }] },
    ],
  ])('refuses an unknown %s field', async (format, spec) => {
    await expect(buildFromSpec(format, JSON.stringify(spec), settings)).rejects.toMatchObject({
      params: { reason: NicheReason.INVALID_SPEC },
    });
  });
});

const toVtt = (srt: string): string =>
  convertCues(Buffer.from(srt), FileFormat.VTT, 100).bytes.toString('utf8');

describe('subtitles keep every cue and word', () => {
  const expected =
    'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHi\n\n00:00:03.000 --> 00:00:04.000\nBye\n';
  const twoCues = (separator: string): string =>
    `1\n00:00:01,000 --> 00:00:02,000\nHi\n${separator}2\n00:00:03,000 --> 00:00:04,000\nBye\n`;

  it.each([' \n', '\t\n', '\u00A0\n', ' \n\n', ''])('splits cues separated by %j', (separator) => {
    expect(toVtt(twoCues(separator))).toBe(expected);
  });

  it('keeps a cue whose own text holds a line of spaces', () => {
    expect(toVtt('1\n00:00:01,000 --> 00:00:02,000\nHi\n \nthere\n')).toContain('Hi\nthere\n');
  });

  it('keeps comparisons and strips real tags', () => {
    expect(cueText('if x < 5 and y > 3 stop')).toBe('if x < 5 and y > 3 stop');
    expect(cueText('a <b and c> d')).toBe('a <b and c> d');
    expect(cueText('<i>a</i> <font color="#fff">b</font> <v Fred>c</v> <c.loud>d</c>')).toBe(
      'a b c d',
    );
    expect(cueText('<00:00:01.500>x<img src=x onerror=alert(1)></script>')).toBe('x');
    expect(toVtt('1\n00:00:01,000 --> 00:00:02,000\nif x < 5 and y > 3 stop\n')).toContain(
      'if x &lt; 5 and y > 3 stop',
    );
  });

  it('keeps comparisons written as VTT entities and in a spec', async () => {
    const vtt = 'WEBVTT\n\n00:01.000 --> 00:02.000\nif x &lt; 5 and y &gt; 3 stop\n';
    expect(convertCues(Buffer.from(vtt), FileFormat.SRT, 10).bytes.toString('utf8')).toContain(
      'if x < 5 and y > 3 stop',
    );
    const spec = { cues: [{ startMs: 0, endMs: 900, text: 'if x < 5 and y > 3 stop' }] };
    const srt = await buildFromSpec(FileFormat.SRT, JSON.stringify(spec), settings);
    expect(srt.bytes.toString('utf8')).toContain('if x < 5 and y > 3 stop');
  });
});

const rtf = (body: string): string => rtfToText(Buffer.from(`{\\rtf1\\ansi\\ansicpg1252 ${body}}`));

describe('rtf text', () => {
  it(String.raw`honours \ucN`, () => {
    expect(rtf(String.raw`\uc0\u321 \'f3d\u378 \u8594 abc`)).toBe('Łódź→abc');
    expect(rtf(String.raw`\u321?\'f3d\u378?`)).toBe('Łódź');
    expect(rtf(String.raw`\uc2\u26085 \'93\'fax`)).toBe('日x');
  });

  it(String.raw`scopes \ucN to its group and never skips past it`, () => {
    expect(rtf(String.raw`{\uc0\u321 a}\u321?b`)).toBe('ŁaŁb');
    expect(rtf(String.raw`{\uc3\u321 ?}abc`)).toBe('Łabc');
    expect(rtf(String.raw`\uc9999999999\u321 ab`)).toBe('Ł');
  });

  it('keeps table cells and rows apart', () => {
    expect(
      rtf(String.raw`\trowd\cellx10\intbl 10\cell 20\cell\row \trowd 30\cell\cell 40\cell\row end`),
    ).toBe('10\t20\n30\t\t40\nend');
  });
});
