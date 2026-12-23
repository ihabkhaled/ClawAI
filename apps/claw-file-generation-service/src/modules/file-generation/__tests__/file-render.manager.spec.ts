import { FileErrorCode, FileFormat } from '@claw/shared-types';
import JSZip from 'jszip';

import {
  documentTranslationSettings,
  DocumentTranslator,
  type TranslationModelPort,
} from '../../document-translation';
import { buildNicheFile } from '../../niche-formats';
import { buildProjectBundle } from '../../project-bundle';
import { frame } from '../../project-bundle/__tests__/project-fixtures';
import { renderVisual } from '../../visuals';
import { convertToDocx } from '../adapters/docx.adapter';
import { FileExecutionManager } from '../managers/file-execution.manager';
import { FileRenderManager } from '../managers/file-render.manager';
import { FileGenerationSettings } from '../services/file-generation-settings';
import { type FileGenerationRecord } from '../types/file-generation.types';
import { type SourceFile } from '../types/file-render-job.types';

const attempt = new Date(1);

/** The real renderers, in this process: a worker file exists only in a build. */
function build(source?: SourceFile, values: Record<string, unknown> = {}) {
  const reader = {
    get: ({ key, default: seeded }: { key: string; default: unknown }) => values[key] ?? seeded,
  };
  const load = vi.fn().mockResolvedValue(source);
  const model = {
    translate: vi.fn<TranslationModelPort['translate']>(async ({ segments }) => ({
      segments: segments.map(({ id, text }) => ({ id, text: text.toUpperCase() })),
      inputTokens: 1,
      outputTokens: 1,
      provider: 'GEMINI',
      model: 'flash',
    })),
  };
  const meter = { reserve: async () => ({ ok: true }), finalize: vi.fn(), release: vi.fn() };
  const settings = new FileGenerationSettings(reader as never);
  const manager = new FileRenderManager(
    new FileExecutionManager(),
    settings,
    { load },
    new DocumentTranslator(model, meter, () => settings.valuesOf(documentTranslationSettings)),
    {
      niche: buildNicheFile,
      project: async (request) => buildProjectBundle(request),
      visual: renderVisual,
    },
  );
  const render = (job: Record<string, unknown>) =>
    manager.render(
      {
        id: 'g1',
        userId: 'u1',
        kind: 'DOCUMENT',
        content: '',
        title: null,
        filename: null,
        provider: 'GEMINI',
        model: 'flash',
        renderOptions: null,
        ...job,
      } as unknown as FileGenerationRecord,
      attempt,
      new AbortController().signal,
    );
  return { render, load, model };
}

describe('FileRenderManager', () => {
  it('writes a document with the live render settings', async () => {
    const job = { format: 'CSV', content: 'name\nعلي' };
    const bom = Buffer.from('\uFEFF');

    const seeded = await build().render(job);
    const changed = await build(undefined, { 'filerender.csvBomEnabled': false }).render(job);

    expect(seeded.buffer.subarray(0, 3)).toEqual(bom);
    expect(changed.buffer.subarray(0, 3)).not.toEqual(bom);
  });

  it('writes a calendar from its spec', async () => {
    const { buffer, info } = await build().render({
      kind: 'NICHE',
      format: 'ICS',
      renderOptions: { contentFormat: 'json' },
      content: JSON.stringify({
        events: [{ title: 'Standup', start: '2026-12-23T09:00', timeZone: 'UTC' }],
      }),
    });

    expect(buffer.toString()).toMatch(/^BEGIN:VCALENDAR[\s\S]*SUMMARY:Standup/u);
    expect(info).toEqual({ notes: ['timeZoneUsed'], timeZones: ['UTC'] });
  });

  it('reads the text of a source file the user owns', async () => {
    const { render, load } = build({
      bytes: await convertToDocx('Hello from Word.'),
      format: FileFormat.DOCX,
    });

    const { buffer } = await render({
      kind: 'NICHE',
      format: 'TXT',
      renderOptions: { sourceFileId: 'f1', contentFormat: 'json' },
    });

    expect(buffer.toString()).toContain('Hello from Word.');
    expect(load).toHaveBeenCalledWith('f1', 'u1', expect.any(Function), expect.any(AbortSignal));
  });

  it('refuses a source its renderer cannot read, never writing something else', async () => {
    const { render } = build({ bytes: Buffer.from('x'), format: FileFormat.PNG });
    const options = { renderOptions: { sourceFileId: 'f1', targetLanguage: 'fr' } };

    await expect(render({ kind: 'NICHE', format: 'TXT', ...options })).rejects.toMatchObject({
      code: FileErrorCode.UNSUPPORTED_FORMAT,
    });
    for (const [kind, format] of [
      ['VISUAL', 'SVG'],
      ['PROJECT', 'ZIP'],
      ['TRANSLATION', 'DOCX'],
    ]) {
      await expect(render({ kind, format, ...options })).rejects.toMatchObject({
        code: FileErrorCode.UNSUPPORTED_SOURCE,
      });
    }
  });

  it('names the unit of every limit it refuses over', async () => {
    const translation = { kind: 'TRANSLATION', format: 'TXT', content: 'one\ntwo\nthree' };
    const options = { renderOptions: { targetLanguage: 'fr' } };
    const events = [1, 2].map((day) => ({ title: 'a', start: `2026-12-0${String(day)}` }));
    const calendar = { kind: 'NICHE', format: 'ICS', content: JSON.stringify({ events }) };
    const refusal = async (values: Record<string, unknown>, job: Record<string, unknown>) =>
      build(undefined, values)
        .render(job)
        .then(
          () => null,
          (error: { params?: unknown }) => error.params,
        );

    expect(
      await refusal({ 'doctranslate.maxInputBytes': 5 }, { ...translation, ...options }),
    ).toMatchObject({ limit: 5, got: 13, what: 'bytes' });
    expect(
      await refusal({ 'doctranslate.maxLines': 2 }, { ...translation, ...options }),
    ).toMatchObject({ limit: 2, got: 3, what: 'lines' });
    expect(await refusal({ 'niche.calendar.maxEvents': 1 }, calendar)).toMatchObject({
      limit: 1,
      got: 2,
      what: 'entries',
    });
    expect(
      await refusal(
        { 'project.maxManifestBytes': 3 },
        { kind: 'PROJECT', format: 'ZIP', content: '{"a":1}' },
      ),
    ).toMatchObject({ limit: 3, got: 7, what: 'bytes' });
    expect(
      await refusal(
        { 'visuals.maxSpecBytes': 3 },
        { kind: 'VISUAL', format: 'SVG', content: '{"a":1}' },
      ),
    ).toMatchObject({ limit: 3, got: 7, what: 'bytes' });
  });

  it('draws a chart from an attached CSV and counts the rows it left out', async () => {
    const { render } = build({
      bytes: Buffer.from('city,sales\nCairo,5\nGiza,none\nTanta,7\n'),
      format: FileFormat.CSV,
    });

    const { buffer, info } = await render({
      kind: 'VISUAL',
      format: 'SVG',
      renderOptions: { sourceFileId: 'f1' },
      content: JSON.stringify({
        type: 'chart',
        chart: 'bar',
        table: { category: 'city', values: [{ column: 'sales' }] },
      }),
    });

    expect(buffer.toString()).toMatch(/^<svg/u);
    expect(info).toEqual({ skippedRows: 1 });
  });

  it('packs a project and reports it, or names the files to ask for again', async () => {
    const manifest = JSON.stringify({
      title: 'Site',
      entry: 'index.html',
      files: [{ path: 'index.html' }, { path: 'README.md' }],
    });
    const page = frame('index.html', '<!doctype html><p>Hi</p>');
    const job = (batches: string[]) => ({
      kind: 'PROJECT',
      format: 'ZIP',
      content: manifest,
      renderOptions: { project: { batches } },
    });

    const { buffer, info } = await build().render(job([page, frame('README.md', '# Site')]));
    const archive = await JSZip.loadAsync(buffer);

    expect(Object.values(archive.files).some(({ name }) => name.endsWith('index.html'))).toBe(true);
    expect(info?.project?.files).toHaveLength(2);
    await expect(build().render(job([page]))).rejects.toMatchObject({
      info: { issues: [{ kind: 'missing', path: 'README.md' }] },
    });
  });

  it('translates a file on the model of the request, under one id per attempt', async () => {
    const { render, model } = build({ bytes: Buffer.from('good morning'), format: FileFormat.TXT });

    const { buffer } = await render({
      kind: 'TRANSLATION',
      format: 'TXT',
      renderOptions: { sourceFileId: 'f1', targetLanguage: 'fr' },
    });

    expect(buffer.toString()).toBe('GOOD MORNING');
    expect(model.translate).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: 'file:g1:1',
        userId: 'u1',
        writer: { provider: 'GEMINI', model: 'flash' },
      }),
    );
  });
});
