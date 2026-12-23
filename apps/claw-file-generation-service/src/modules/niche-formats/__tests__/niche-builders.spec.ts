import { describe, expect, it } from 'vitest';

import { FileFormat } from '@claw/shared-types';

import { NicheReason } from '../enums/niche.enums';
import { defaultNicheSettings } from './support-niche-settings';
import { buildFromSpec, buildFromText } from '../utilities/niche-build.utility';
import { buildNicheFile } from '../utilities/niche-file.utility';
import { rtfToText } from '../utilities/rtf.utility';
import { isWatertight } from '../utilities/stl.utility';
import { roundTriangles, solidTriangles } from '../utilities/stl-mesh.utility';
import { cuesFromSegments, parseSubtitles, shiftCues } from '../utilities/subtitle.utility';
import { checkMath } from '../utilities/tex.utility';

const settings = defaultNicheSettings();

async function make(format: FileFormat, spec: unknown): Promise<string> {
  const built = await buildFromSpec(format, JSON.stringify(spec), settings);
  return built.bytes.toString('utf8');
}

const event = { title: 'Dentist', start: '2026-12-29T15:00', timeZone: 'Africa/Cairo' };

describe('ics', () => {
  it('names the time zones it used, once each, and none for a whole day', async () => {
    const zones = async (events: Array<Record<string, unknown>>) => {
      const result = await buildNicheFile({
        input: FileFormat.JSON,
        output: FileFormat.ICS,
        bytes: Buffer.from(JSON.stringify({ events })),
        values: settings,
      });
      return result.ok ? [result.notes, result.timeZones] : result;
    };
    const at = (timeZone: string) => ({ title: 'a', start: '2026-12-29T15:00', timeZone });

    await expect(
      zones([at('Europe/Paris'), at('Africa/Cairo'), at('Europe/Paris')]),
    ).resolves.toEqual([['timeZoneUsed'], ['Europe/Paris', 'Africa/Cairo']]);
    await expect(zones([{ title: 'a', start: '2026-12-29' }])).resolves.toEqual([[], undefined]);
  });

  it('writes a timed event in UTC and never an organiser', async () => {
    const ics = await make(FileFormat.ICS, { events: [event] });
    expect(ics).toContain('DTSTART:20261229T130000Z');
    expect(ics).toContain('DTEND:20261229T140000Z');
    expect(ics).not.toMatch(/ORGANIZER|ATTENDEE/u);
  });

  it('keeps wall-clock time on a recurring event with a VTIMEZONE', async () => {
    const ics = await make(FileFormat.ICS, {
      events: [{ ...event, timeZone: 'Europe/Paris', recurrence: { frequency: 'WEEKLY' } }],
    });
    expect(ics).toContain('DTSTART;TZID=Europe/Paris:20261229T150000');
    expect(ics).toContain('RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU');
    expect(ics).toContain('RRULE:FREQ=WEEKLY');
  });

  it('writes an all-day yearly birthday', async () => {
    const ics = await make(FileFormat.ICS, {
      events: [
        { title: 'عيد ميلاد ماما', start: '2027-05-12', recurrence: { frequency: 'YEARLY' } },
      ],
    });
    expect(ics).toContain('DTSTART;VALUE=DATE:20270512');
    expect(ics).toContain('DTEND;VALUE=DATE:20270513');
  });

  it('escapes and folds so a title cannot add a property', async () => {
    const ics = await make(FileFormat.ICS, {
      events: [{ ...event, title: `a\r\nATTENDEE:mailto:x@y.z;${'長'.repeat(100)}` }],
    });
    expect(ics).not.toContain('\r\nATTENDEE');
    for (const line of ics.split('\r\n')) {
      expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    }
  });

  it.each([
    [{ title: 'x', start: '2026-12-29T15:00' }, NicheReason.UNKNOWN_TIME_ZONE],
    [{ ...event, timeZone: 'Mars/Base' }, NicheReason.UNKNOWN_TIME_ZONE],
    [{ ...event, start: '2026-02-30T10:00' }, NicheReason.INVALID_SPEC],
    [{ ...event, end: '2026-12-29T14:00' }, NicheReason.INVALID_SPEC],
  ])('refuses %o', async (bad, reason) => {
    await expect(make(FileFormat.ICS, { events: [bad] })).rejects.toMatchObject({
      params: { reason },
    });
  });
});

describe('vcf', () => {
  it('keeps the plus and leading zeros and reads Arabic digits', async () => {
    const vcf = await make(FileFormat.VCF, {
      contacts: [
        { fullName: 'Sara Ali', phones: [{ number: '+20 100 123 4567' }] },
        { fullName: 'أحمد', phones: [{ number: '٠١٠٠١٢٣٤٥٦٧' }] },
      ],
    });
    expect(vcf).toContain('TEL;TYPE=CELL:+20 100 123 4567');
    expect(vcf).toContain('TEL;TYPE=CELL:01001234567');
    expect(vcf.match(/BEGIN:VCARD/gu)).toHaveLength(2);
  });

  it.each([[[]], [[{ fullName: 'x', phones: [{ number: 'call me\nX:1' }] }]]])(
    'refuses %o',
    async (contacts) => {
      await expect(make(FileFormat.VCF, { contacts })).rejects.toThrow();
    },
  );
});

describe('subtitles', () => {
  it('strips markup and arrows from cue text', async () => {
    const vtt = await make(FileFormat.VTT, {
      cues: [{ startMs: 0, endMs: 900, text: '<script>x</script> a --> b & c' }],
    });
    expect(vtt).toBe('WEBVTT\n\n00:00:00.000 --> 00:00:00.900\nx a → b &amp; c\n');
  });

  it.each(['', 'not subtitles', '1\n00:00:02,000 --> 00:00:01,000\nx\n'])('refuses %j', (bad) => {
    expect(() => parseSubtitles(bad, 10)).toThrow();
  });

  it('shifts without losing a cue', () => {
    const cues = [{ startMs: 1000, endMs: 3000, text: 'a' }];
    expect(shiftCues(cues, -2000)).toEqual({
      cues: [{ startMs: 0, endMs: 1000, text: 'a' }],
      clamped: true,
    });
    expect(() => shiftCues(cues, -5000)).toThrow();
  });

  it('refuses a transcript without real times and splits long segments', () => {
    const one = [{ startMs: 0, endMs: 60_000, text: 'all of it' }];
    expect(() => cuesFromSegments(one, settings)).toThrow(
      expect.objectContaining({ params: { reason: NicheReason.TIMING_UNAVAILABLE } }),
    );
    const long = [
      { startMs: 0, endMs: 20_000, text: '字幕'.repeat(200) },
      { startMs: 20_000, endMs: 22_000, text: 'ok' },
    ];
    const cues = cuesFromSegments(long, settings);
    expect(cues.length).toBeGreaterThan(3);
    for (const cue of cues) {
      expect(cue.endMs).toBeGreaterThan(cue.startMs);
      expect(cue.text.split('\n').length).toBeLessThanOrEqual(2);
    }
  });
});

describe('notebook and tex', () => {
  it('never carries outputs', async () => {
    const text = await make(FileFormat.IPYNB, {
      cells: [{ type: 'code', source: 'print(1)\nprint(2)', outputs: ['fake'] }],
    });
    expect(JSON.parse(text).cells[0]).toMatchObject({ outputs: [], execution_count: null });
    expect(text).not.toContain('fake');
  });

  it('escapes prose', async () => {
    const tex = await make(FileFormat.TEX, {
      blocks: [{ kind: 'paragraph', text: String.raw`100% \input{/etc/passwd}` }],
    });
    expect(tex).toContain(String.raw`100\% \textbackslash{}input\{/etc/passwd\}`);
  });

  it.each([
    String.raw`\input{/etc/passwd}`,
    String.raw`\immediate\write18{rm}`,
    String.raw`x^^5cinput`,
    String.raw`\def\a{b}`,
    String.raw`x \] \[`,
    String.raw`$x$`,
    String.raw`\begin{filecontents}{a}\end{filecontents}`,
    String.raw`\begin\bgroup`,
    String.raw`\frac{1}{2`,
  ])('refuses the equation %s', (math) => {
    expect(() => checkMath(math)).toThrow();
  });

  it('accepts ordinary math', () => {
    const math = String.raw`\sum_{i=1}^{n} \frac{1}{i^2} \le \begin{pmatrix}1 & 0\\ 0 & 1\end{pmatrix}`;
    expect(checkMath(math)).toBe(math);
  });
});

describe('books and documents', () => {
  it('builds an RTL epub with chapters, no script and no remote image', async () => {
    const built = await buildFromSpec(
      FileFormat.EPUB,
      JSON.stringify({
        title: 'حكاية',
        language: 'ar',
        chapters: [
          { title: 'واحد', markdown: 'نص <script>alert(1)</script> ![x](http://e/x.png)' },
          { title: 'اثنان', markdown: '- a & b\n\n---\n' },
        ],
      }),
      settings,
    );
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(built.bytes);
    const chapter = (await zip.file('OEBPS/chapter-1.xhtml')?.async('string')) ?? '';
    expect(chapter).toContain('dir="rtl"');
    expect(chapter).not.toMatch(/<script|<img/u);
    expect(await zip.file('OEBPS/content.opf')?.async('string')).toContain(
      'page-progression-direction="rtl"',
    );
  });

  it.each([FileFormat.ODT, FileFormat.RTF, FileFormat.EPUB])('makes %s from text', async (out) => {
    const built = await buildFromText(
      out,
      Buffer.from('# Titre\nécole  日本 😀 {x} \\y'),
      settings,
    );
    expect(built.bytes.length).toBeGreaterThan(50);
  });

  it('round-trips unicode through RTF', async () => {
    const built = await buildFromText(FileFormat.RTF, Buffer.from('é 日本 😀 {x} \\y'), settings);
    expect(rtfToText(built.bytes)).toBe('é 日本 😀 {x} \\y');
  });

  it.each([Buffer.from([0, 1, 2, 3]), Buffer.from([0xc3, 0x28]), Buffer.from('  \n ')])(
    'refuses binary or empty text',
    async (bytes) => {
      await expect(buildFromText(FileFormat.EPUB, bytes, settings)).rejects.toThrow();
    },
  );
});

describe('stl', () => {
  const box = (at: number[], size: number[], cut = false) => ({ at, size, cut });

  it('builds a watertight open box with a lid', async () => {
    const built = await buildFromSpec(
      FileFormat.STL,
      JSON.stringify({
        bodies: [
          {
            kind: 'solid',
            boxes: [box([0, 0, 0], [40, 30, 20]), box([2, 2, 2], [36, 26, 18], true)],
          },
          { kind: 'solid', boxes: [box([50, 0, 0], [40, 30, 2])] },
          { kind: 'tube', at: [0, 100, 0], radius: 10, innerRadius: 5, height: 5 },
          { kind: 'cylinder', at: [40, 100, 0], radius: 10, height: 5 },
        ],
      }),
      settings,
    );
    expect(built.bytes.length).toBe(84 + built.bytes.readUInt32LE(80) * 50);
  });

  it('winds every face outward', () => {
    for (const mesh of [
      solidTriangles([{ at: [0, 0, 0], size: [2, 3, 4], cut: false }], 100),
      roundTriangles([0, 0, 0], 3, 1, 2),
      roundTriangles([0, 0, 0], 3, 0, 2),
    ]) {
      expect(isWatertight(mesh)).toBe(true);
      const volume = mesh.reduce(
        (sum, [a, b, c]) =>
          sum +
          (a[0] * (b[1] * c[2] - b[2] * c[1]) -
            a[1] * (b[0] * c[2] - b[2] * c[0]) +
            a[2] * (b[0] * c[1] - b[1] * c[0])) /
            6,
        0,
      );
      expect(volume).toBeGreaterThan(0);
    }
  });

  it.each([
    [[{ kind: 'solid', boxes: [box([0, 0, 0], [1, 1, 1]), box([1, 1, 0], [1, 1, 1])] }]],
    [
      [
        { kind: 'cylinder', at: [0, 0, 0], radius: 5, height: 5 },
        { kind: 'cylinder', at: [1, 0, 0], radius: 5, height: 5 },
      ],
    ],
    [[{ kind: 'solid', boxes: [box([0, 0, 0], [1e9, 1, 1])] }]],
    [[{ kind: 'tube', at: [0, 0, 0], radius: 1, innerRadius: 2, height: 1 }]],
    [[{ kind: 'solid', boxes: [box([0, 0, 0], [1, 1, 1], true)] }]],
  ])('refuses %o', async (bodies) => {
    await expect(
      buildFromSpec(FileFormat.STL, JSON.stringify({ bodies }), settings),
    ).rejects.toThrow();
  });
});
