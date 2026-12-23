import { exportFileSchema, generateFileSchema } from '../dto/generate-file.dto';

const body = (extra: Record<string, unknown> = {}) => ({
  prompt: 'make me a file',
  content: 'Words of the file.',
  format: 'PDF',
  provider: 'GEMINI',
  model: 'flash',
  userId: 'u1',
  ...extra,
});
const accepts = (extra: Record<string, unknown>) =>
  generateFileSchema.safeParse(body(extra)).success;
const spec = '{"events":[]}';

describe('generateFileSchema', () => {
  it('keeps the reservation the caller holds', () => {
    const parsed = generateFileSchema.parse(body({ reservationId: 'res-1' }));

    expect(parsed.reservationId).toBe('res-1');
  });

  it.each([
    ['a document', {}],
    ['a calendar from a spec', { format: 'ICS', content: spec }],
    ['a book from Markdown', { format: 'EPUB' }],
    ['subtitles from cues', { format: 'VTT', content: '1\n00:00', contentFormat: 'srt' }],
    ['the text of a source file', { format: 'TXT', kind: 'NICHE', content: '', sourceFileId: 'f' }],
    ['a picture', { format: 'PNG', content: spec }],
    ['a chart of an attached CSV', { format: 'SVG', content: spec, sourceFileId: 'f' }],
    ['a diagram as PDF', { format: 'PDF', kind: 'VISUAL', content: spec }],
    ['a project', { format: 'ZIP', kind: 'PROJECT', content: spec, project: { batches: ['x'] } }],
    [
      'a translation',
      { format: 'DOCX', kind: 'TRANSLATION', content: '', sourceFileId: 'f', targetLanguage: 'ar' },
    ],
  ])('accepts %s', (_name, extra) => {
    expect(accepts(extra)).toBe(true);
  });

  it.each([
    ['an unknown format', { format: 'EXE' }],
    ['a format of another kind', { format: 'ICS', kind: 'VISUAL', content: spec }],
    ['a picture as a document', { format: 'PNG', kind: 'DOCUMENT' }],
    ['a calendar from Markdown', { format: 'ICS', contentFormat: 'md' }],
    ['TXT from a spec', { format: 'TXT', kind: 'NICHE', content: spec }],
    ['a document from a file', { sourceFileId: 'f' }],
    ['content and a source file', { format: 'RTF', sourceFileId: 'f' }],
    ['a chart with no spec', { format: 'SVG', content: '', sourceFileId: 'f' }],
    ['a translation with no language', { format: 'DOCX', kind: 'TRANSLATION' }],
    ['a language without a translation', { targetLanguage: 'ar' }],
    ['a project with no files', { format: 'ZIP', kind: 'PROJECT', content: spec }],
    ['no content and no source', { content: '' }],
  ])('refuses %s', (_name, extra) => {
    expect(accepts(extra)).toBe(false);
  });

  it('gives a project one text budget for its manifest and files together', () => {
    const batch = 'x'.repeat(600_000);
    const project = (batches: string[]) => ({
      format: 'ZIP',
      kind: 'PROJECT',
      content: spec,
      project: { batches },
    });

    expect(accepts(project([batch]))).toBe(true);
    expect(accepts(project([batch, batch]))).toBe(false);
  });
});

describe('exportFileSchema', () => {
  it.each([
    ['EPUB', true],
    ['RTF', true],
    ['DOCX', true],
    ['ICS', false],
    ['PNG', false],
  ])('text to %s -> %s', (format, expected) => {
    expect(exportFileSchema.safeParse({ content: 'words', format }).success).toBe(expected);
  });
});
