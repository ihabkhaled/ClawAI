import JSZip from 'jszip';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LinkFileFormat, LinkFileResultCode, Permission } from '@claw/shared-types';

import { downloadLink } from '../../../../common/utilities/link-download.utility';
import { MAX_FILE_SIZE } from '../../types/files.types';
import { fileSlots } from '../../__tests__/support/file-slots.helper';
import { LinkFileService } from '../link-file.service';

vi.mock('../../../../common/utilities/link-download.utility', () => ({ downloadLink: vi.fn() }));

const URL_BASE = 'https://example.com';

type Setup = {
  permissions?: string[];
  isAdmin?: boolean;
  outage?: boolean;
  settings?: Record<string, number>;
};

function setup(options: Setup = {}) {
  const stored: Array<{ filename: string; mimeType: string; bytes: Buffer }> = [];
  const files = {
    scanBeforeUse: vi.fn(),
    readOwnedFile: vi.fn(),
    createInternalFile: vi.fn(
      async (
        body: { filename: string; mimeType: string; contentBase64: string },
        _options?: unknown,
      ) => {
        const bytes = Buffer.from(body.contentBase64, 'base64');
        stored.push({ filename: body.filename, mimeType: body.mimeType, bytes });
        return { id: 'out-1', ...body, sizeBytes: bytes.length };
      },
    ),
  };
  const settings = {
    get: (definition: { key: string; default: unknown }) =>
      options.settings?.[definition.key] ?? definition.default,
  };
  const entitlements = {
    getEntitlements: vi.fn(async () => {
      if (options.outage) {
        throw new Error('auth down');
      }
      return {
        isAdmin: options.isAdmin ?? false,
        permissions: options.permissions ?? [Permission.FILES_USE],
      };
    }),
  };
  const service = new LinkFileService(
    files as never,
    settings as never,
    entitlements as never,
    fileSlots(entitlements),
  );
  return { service, files, stored };
}

function serve(buffer: Buffer | string, contentType: string, url = `${URL_BASE}/a`): void {
  vi.mocked(downloadLink).mockResolvedValue({
    ok: true,
    buffer: Buffer.from(buffer),
    contentType,
    finalUrl: url,
    dispositionName: '',
  });
}

const ask = (format: LinkFileFormat, url = `${URL_BASE}/a`) => ({ userId: 'u1', url, format });

async function zipOf(entries: Record<string, string>): Promise<Buffer> {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(entries)) {
    zip.file(name, content);
  }
  return zip.generateAsync({ type: 'nodebuffer' });
}

beforeEach(() => vi.mocked(downloadLink).mockReset());

describe('1. a deeply nested page cannot freeze the service', () => {
  const deep = `<html><body>${'<div>'.repeat(1_000)}Solar power for homes.${'</div>'.repeat(1_000)}</body></html>`;

  it('stops at the time limit, answers honestly and keeps the event loop turning', async () => {
    const { service } = setup({ settings: { 'file.link.pageReadTimeoutMs': 1_000 } });
    serve(deep, 'text/html');
    let ticks = 0;
    const timer = setInterval(() => {
      ticks += 1;
    }, 50);
    const started = Date.now();

    const result = await service.deliver(ask(LinkFileFormat.PDF));
    clearInterval(timer);

    expect(result.code).toBe(LinkFileResultCode.PAGE_TOO_COMPLEX);
    expect(Date.now() - started).toBeLessThan(4_000);
    expect(ticks).toBeGreaterThan(5);
  }, 30_000);
});

describe('2. the renderer is given content that keeps its structure', () => {
  it('a CSV becomes a real table, not one long cell', async () => {
    const { service } = setup();
    serve('name,price\n"Pen, blue",2\n*star*,3\n', 'text/csv', `${URL_BASE}/p.csv`);

    const result = await service.deliver(ask(LinkFileFormat.XLSX, `${URL_BASE}/p.csv`));

    expect(result.render?.markdown).toBe(
      '| name | price |\n| --- | --- |\n| Pen\\, blue | 2 |\n| \\*star\\* | 3 |',
    );
  });

  it('plain text keeps every line, and its Markdown characters stay text', async () => {
    const { service } = setup();
    serve('# not a heading\n- not a list\n\n  indented', 'text/plain', `${URL_BASE}/n.txt`);

    const result = await service.deliver(ask(LinkFileFormat.PDF, `${URL_BASE}/n.txt`));

    expect(result.render?.markdown).toContain('\\# not a heading\\\n\\- not a list\n\n');
    expect(result.render?.markdown).toContain('&nbsp;&nbsp;indented');
  });

  it('a workbook becomes one table per sheet, empty cells kept in place', async () => {
    const workbook = await zipOf({
      '[Content_Types].xml':
        '<?xml version="1.0"?><Types><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
      'xl/workbook.xml': '<workbook><sheets><sheet name="Costs" sheetId="1"/></sheets></workbook>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>item</t></is></c><c r="B1" t="inlineStr"><is><t>qty</t></is></c><c r="C1" t="inlineStr"><is><t>price</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>pen</t></is></c><c r="C2"><v>4</v></c></row></sheetData></worksheet>',
    });
    const { service } = setup();
    serve(
      workbook,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      `${URL_BASE}/c.xlsx`,
    );

    const result = await service.deliver(ask(LinkFileFormat.PDF, `${URL_BASE}/c.xlsx`));

    expect(result.render?.markdown).toContain(
      '## Costs\n\n| item | qty | price |\n| --- | --- | --- |\n| pen |  | 4 |',
    );
  });
});

describe('5. a safe text extension is trusted when the content is text', () => {
  it.each([
    ['data.csv', 'text/plain', LinkFileFormat.ORIGINAL, 'data.csv', 'text/csv'],
    ['data.csv', 'application/octet-stream', LinkFileFormat.ORIGINAL, 'data.csv', 'text/csv'],
    ['main.py', 'text/plain', LinkFileFormat.ORIGINAL, 'main.py', 'text/x-python'],
    ['conf.yaml', 'text/plain', LinkFileFormat.ORIGINAL, 'conf.yaml', 'text/x-yaml'],
  ])('%s sent as %s keeps its name', async (name, header, format, filename, mimeType) => {
    const { service, stored } = setup();
    serve('a,b\n1,2\n', header, `${URL_BASE}/${name}`);

    await service.deliver(ask(format, `${URL_BASE}/${name}`));

    expect(stored[0]).toMatchObject({ filename, mimeType });
  });

  it('a CSV served as text/plain can become Excel', async () => {
    const { service } = setup();
    serve('a,b\n1,2\n', 'text/plain', `${URL_BASE}/data.csv`);

    const result = await service.deliver(ask(LinkFileFormat.XLSX, `${URL_BASE}/data.csv`));

    expect(result.code).toBe(LinkFileResultCode.RENDER_NEEDED);
  });

  it('binary bytes are not believed to be a CSV', async () => {
    const { service } = setup();
    serve(Buffer.from([0, 1, 2, 3, 0, 255]), 'application/octet-stream', `${URL_BASE}/data.csv`);

    const result = await service.deliver(ask(LinkFileFormat.XLSX, `${URL_BASE}/data.csv`));

    expect(result.code).not.toBe(LinkFileResultCode.RENDER_NEEDED);
  });
});

describe('7 and 8. a limit is named, not "try again"', () => {
  it('a link over the length limit', async () => {
    const { service } = setup();

    const result = await service.deliver(
      ask(LinkFileFormat.ORIGINAL, `${URL_BASE}/${'x'.repeat(9_000)}`),
    );

    expect(result.code).toBe(LinkFileResultCode.URL_TOO_LONG);
    expect(downloadLink).not.toHaveBeenCalled();
  });

  it('a result over the storage limit', async () => {
    const { service, stored } = setup();
    serve(Buffer.alloc(MAX_FILE_SIZE + 1, 'a'), 'text/plain', `${URL_BASE}/big.txt`);

    const result = await service.deliver(ask(LinkFileFormat.ORIGINAL, `${URL_BASE}/big.txt`));

    expect(result.code).toBe(LinkFileResultCode.OUTPUT_TOO_LARGE);
    expect(stored).toHaveLength(0);
  }, 30_000);
});

describe('9. the file permission is checked like an upload', () => {
  it.each([LinkFileFormat.ORIGINAL, LinkFileFormat.PDF])(
    'refuses %s without FILES_USE before anything is fetched',
    async (format) => {
      const { service, files } = setup({ permissions: [] });
      serve('hello', 'text/plain');

      const result = await service.deliver(ask(format));

      expect(result.code).toBe(LinkFileResultCode.NOT_ALLOWED);
      expect(downloadLink).not.toHaveBeenCalled();
      expect(files.readOwnedFile).not.toHaveBeenCalled();
    },
  );

  it('lets an administrator through', async () => {
    const { service } = setup({ permissions: [], isAdmin: true });
    serve('hello', 'text/plain', `${URL_BASE}/n.txt`);

    const result = await service.deliver(ask(LinkFileFormat.ORIGINAL, `${URL_BASE}/n.txt`));

    expect(result.code).toBe(LinkFileResultCode.DELIVERED);
  });

  it('fails closed when permissions cannot be read', async () => {
    const { service } = setup({ outage: true });

    const result = await service.deliver(ask(LinkFileFormat.ORIGINAL));

    expect(result.code).toBe(LinkFileResultCode.FAILED);
    expect(downloadLink).not.toHaveBeenCalled();
  });
});

describe('10. a handed-back file is stored as one', () => {
  it('tells the store not to process it', async () => {
    const { service, files } = setup();
    serve(Buffer.from('ID3\u0003\u0000 audio'), 'audio/mpeg', `${URL_BASE}/s.mp3`);

    await service.deliver(ask(LinkFileFormat.ORIGINAL, `${URL_BASE}/s.mp3`));

    expect(files.createInternalFile.mock.calls[0]?.[1]).toEqual({ handBack: true });
  });
});
