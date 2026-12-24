import { readdirSync, readFileSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FileFormat } from '@claw/shared-types';

import { EditOpKind } from '../enums/office-edit.enum';
import { docx, edit, rels, run, xlsx, zipOf } from './office.fixture';

/**
 * Word and Excel can fetch a page or read another file by themselves: a field `INCLUDETEXT`, the function
 * `WEBSERVICE`, a link to `file:`. Our tools keep such a thing as the writer made it and never follow it.
 */
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const NEVER = 'claw-linked-secret';
const paragraph = `<w:p>${run('Price 5')}</w:p>`;

const calls = {
  fetch: vi.fn(() => Promise.reject(new Error('the network was used'))),
  connect: vi.fn(() => {
    throw new Error('a socket was opened');
  }),
};

beforeEach(() => {
  vi.stubGlobal('fetch', calls.fetch);
  vi.spyOn(net.Socket.prototype, 'connect').mockImplementation(calls.connect);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  calls.fetch.mockClear();
  calls.connect.mockClear();
});

function sources(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' ? [] : sources(path);
    }
    return entry.name.endsWith('.ts') ? [readFileSync(path, 'utf8')] : [];
  });
}

describe('what the editing tools can reach', () => {
  it('has no code that opens a connection or starts a program', () => {
    const engines = join(__dirname, '..', '..');
    const found = ['office-edit', 'mail-merge']
      .flatMap((name) => sources(join(engines, name)))
      .filter((code) =>
        /from 'node:(?:https?|http2|net|tls|dns|dgram|child_process)'|[^.\w]fetch\(|XMLHttpRequest/u.test(
          code,
        ),
      );

    expect(found).toHaveLength(0);
  });

  it('keeps an INCLUDETEXT field as it was and reads nothing for it', async () => {
    const field = `<w:p><w:fldSimple w:instr=' INCLUDETEXT "file:///${NEVER}.docx" '>${run('cached text')}</w:fldSimple></w:p>`;
    const { result, parts, dispose } = await edit({
      format: FileFormat.DOCX,
      content: await zipOf(docx(paragraph + field)),
      operations: [{ kind: EditOpKind.REPLACE_TEXT, find: 'Price 5', replace: 'Price 6' }],
    });
    await dispose();

    expect(result).toMatchObject({ ok: true });
    const main = parts.get('word/document.xml')?.toString('utf8') ?? '';
    // The writer's quotes come back as the entity for a quote: the same attribute.
    expect(main).toContain(`INCLUDETEXT &quot;file:///${NEVER}.docx&quot;`);
    expect(main).toContain('cached text');
    expect(main).toContain('Price 6');
    expect(calls.fetch).not.toHaveBeenCalled();
    expect(calls.connect).not.toHaveBeenCalled();
  });

  it('keeps a WEBSERVICE formula as it was and does not call the address', async () => {
    const cells =
      '<row r="1"><c r="A1"><v>1</v></c><c r="B1"><f>WEBSERVICE("http://127.0.0.1:9/x")</f><v>cached</v></c></row>';
    const { result, parts, dispose } = await edit({
      format: FileFormat.XLSX,
      content: await zipOf(xlsx(cells)),
      operations: [{ kind: EditOpKind.SET_CELL, cell: 'A1', value: 2 }],
    });
    await dispose();

    expect(result).toMatchObject({ ok: true });
    const sheet = parts.get('xl/worksheets/sheet1.xml')?.toString('utf8') ?? '';
    expect(sheet).toMatch(/WEBSERVICE\((?:"|&quot;)http:\/\/127\.0\.0\.1:9\/x(?:"|&quot;)\)/u);
    expect(calls.fetch).not.toHaveBeenCalled();
    expect(calls.connect).not.toHaveBeenCalled();
  });

  it('keeps a link to a local file as it was and does not open it', async () => {
    const { result, parts, dispose } = await edit({
      format: FileFormat.DOCX,
      content: await zipOf(
        docx(paragraph, {
          'word/_rels/document.xml.rels': rels([
            'rId5',
            'hyperlink',
            `file:///${NEVER}.docx`,
            'External',
          ]),
        }),
      ),
      operations: [{ kind: EditOpKind.REPLACE_TEXT, find: 'Price 5', replace: 'Price 6' }],
    });
    await dispose();

    expect(result).toMatchObject({ ok: true });
    expect(parts.get('word/_rels/document.xml.rels')?.toString('utf8')).toContain(
      `file:///${NEVER}.docx`,
    );
    expect(parts.get('word/document.xml')?.toString('utf8')).toContain(
      `<w:document xmlns:w="${W}">`,
    );
    expect(calls.fetch).not.toHaveBeenCalled();
    expect(calls.connect).not.toHaveBeenCalled();
  });
});
