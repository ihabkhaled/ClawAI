import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  FILE_NOTE_CODES,
  FILE_PROJECT_ISSUE_KEYS,
  FILE_REASON_KEYS,
} from '@/constants/file-reason.constants';
import { FileDeleteStatus } from '@/enums/file-delete-status.enum';
import { FileSendChannel } from '@/enums/file-send-channel.enum';
import { Locale } from '@/enums/locale.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';
import { ApiClientError } from '@/services/shared/api-client';
import type { TranslateFunction } from '@/types/i18n.types';
import { readDeliveredFileIds } from '@/utilities/delivered-files.utility';
import { fileDeleteOutcomeText, readFileDelete } from '@/utilities/file-delete-request.utility';
import { fileProjectIssues, fileResultNotes } from '@/utilities/file-result-notes.utility';
import { fileSendErrorText, readFileSend, safeWebLink } from '@/utilities/file-send.utility';
import { readFileTransform } from '@/utilities/file-transform.utility';

const t: TranslateFunction = (key, params) =>
  resolveTranslation(getDictionary(Locale.EN), key, params);

describe('codes with a sentence', () => {
  it.each([
    ...FILE_REASON_KEYS.values(),
    ...[...FILE_NOTE_CODES].map((c) => `chat.fileCard.notes.${c}`),
  ])('%s exists', (key) => {
    expect(t(key)).not.toBe(key);
  });
});

/** Every enum a file service sends as `errorParams.reason` or `check`. */
const REASON_ENUMS: ReadonlyArray<[file: string, name: string]> = [
  ['claw-convert-worker/src/engines/compare/compare.enum.ts', 'CompareReason'],
  ['claw-convert-worker/src/engines/mail-merge/mail-merge.enum.ts', 'MailMergeReason'],
  ['claw-convert-worker/src/engines/office-edit/enums/office-edit.enum.ts', 'EditReason'],
  ['claw-convert-worker/src/engines/pdf/pdf-reason.enum.ts', 'PdfReason'],
  [
    'claw-file-service/src/modules/file-transform/enums/transform-reason.enum.ts',
    'TransformReason',
  ],
  [
    'claw-file-generation-service/src/modules/document-translation/enums/document-translation.enums.ts',
    'TranslationReason',
  ],
  ['claw-file-generation-service/src/modules/niche-formats/enums/niche.enums.ts', 'NicheReason'],
  [
    'claw-file-generation-service/src/modules/project-bundle/enums/project.enum.ts',
    'ProjectReason',
  ],
  ['claw-file-generation-service/src/modules/visuals/enums/visual.enum.ts', 'VisualCheck'],
];
/**
 * Codes that add nothing to the sentence of their error code (`DISABLED` comes with ENGINE_UNAVAILABLE, `nodes` with
 * LIMIT_EXCEEDED and its numbers), or that name a check only an engineer can use.
 */
const SAID_BY_THE_ERROR_CODE = new Set([
  ...['disabled', 'DISABLED', 'BUSY', 'TIMEOUT', 'TOO_LARGE', 'format_off'],
  ...['nodes', 'edges', 'series', 'points', 'rows', 'label_chars', 'png_size'],
  ...['spec_bytes', 'data_bytes', 'output_bytes'],
  ...['spec', 'output', 'render'],
]);

function enumValues(file: string, name: string): string[] {
  const source = readFileSync(path.resolve(__dirname, '../../../..', file), 'utf8');
  const body = source.split(`enum ${name} {`)[1]?.split('}')[0] ?? '';
  return [...body.matchAll(/= '([^']+)'/gu)].map((match) => match[1] ?? '');
}

describe('every reason a service can send', () => {
  it.each(REASON_ENUMS)('%s %s', (file, name) => {
    const values = enumValues(file, name);
    expect(values.length).toBeGreaterThan(0);
    expect(
      values.filter((code) => !FILE_REASON_KEYS.has(code) && !SAID_BY_THE_ERROR_CODE.has(code)),
    ).toEqual([]);
  });

  it('has a sentence for every problem a project check can find', () => {
    const kinds = enumValues(
      'claw-file-generation-service/src/modules/project-bundle/enums/project.enum.ts',
      'ProjectIssueKind',
    );
    expect(kinds).toHaveLength(FILE_PROJECT_ISSUE_KEYS.size);
    for (const kind of kinds) {
      const issues = [{ kind, path: 'src/app.js' }];
      for (const locale of Object.values(Locale)) {
        const translate: TranslateFunction = (key, params) =>
          resolveTranslation(getDictionary(locale), key, params);
        const [text] = fileProjectIssues({ issues }, locale, translate);
        expect(text, `${locale} ${kind}`).toContain('src/app.js');
        expect(text, `${locale} ${kind}`).not.toContain('chat.fileCard');
      }
    }
  });
});

describe('fileProjectIssues', () => {
  it('says what is wrong with which files, one line for each kind of problem', () => {
    const issues = [
      { kind: 'missing', path: 'app.js' },
      { kind: 'broken_link', path: 'index.html', detail: 'x.png' },
      { kind: 'no_readme', path: 'README.md' },
      { kind: 'missing', path: 'app.js' },
      { kind: 'brand_new', path: 'secret-server-word' },
      { kind: 'syntax' },
    ];
    expect(fileProjectIssues({ issues }, 'en', t)).toEqual([
      'Missing: app.js, README.md',
      'Broken link or import: index.html',
    ]);
    expect(fileProjectIssues(null, 'en', t)).toEqual([]);
  });
});

describe('readFileTransform', () => {
  const results = [
    {
      ok: true,
      format: 'pdf',
      outputs: [{ fileId: 'f1', filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 10 }],
      lossNotes: ['layout'],
      missed: [{ name: 'bad.docx', errorCode: 'SOURCE_CORRUPT' }],
    },
    {
      ok: true,
      format: 'txt',
      outputs: [{ fileId: 'f2', filename: 'a.txt' }],
      lossNotes: ['layout', 'formatting'],
      missed: [],
      info: { notes: ['text_only'] },
    },
    { ok: false, format: 'webm', errorCode: 'PLAN_LIMIT', errorParams: { used: 5, limit: 5 } },
  ];

  it('merges the result of each asked format into one card', () => {
    expect(readFileTransform({ fileTransform: { results } })).toEqual({
      files: [
        { fileId: 'f1', filename: 'a.pdf' },
        { fileId: 'f2', filename: 'a.txt' },
      ],
      failures: [{ label: 'WEBM', errorCode: 'PLAN_LIMIT', errorParams: { used: 5, limit: 5 } }],
      missed: [{ label: 'bad.docx', errorCode: 'SOURCE_CORRUPT', errorParams: null }],
      lossNotes: ['layout', 'formatting'],
      infos: [{ notes: ['text_only'] }],
    });
  });

  it.each([null, {}, { fileTransform: null }, { fileTransform: { results: 'x' } }])(
    'reads nothing from %j',
    (metadata) => {
      expect(readFileTransform(metadata)).toBeNull();
    },
  );

  it('does not list the same files twice when older clients get their ids too', () => {
    const deliveredFileIds = ['f1', 'f2'];
    expect(readDeliveredFileIds({ deliveredFileIds, fileTransform: { results } })).toEqual([]);
    // A broken result must not hide files that were delivered.
    expect(readDeliveredFileIds({ deliveredFileIds, fileTransform: {} })).toEqual(deliveredFileIds);
  });
});

describe('fileResultNotes', () => {
  it('says how sure a scan reading is and which pages to check', () => {
    const ocr = {
      confidence: 87.6,
      languages: ['eng'],
      recognisedPages: 3,
      textLayerPages: 0,
      lowConfidencePages: [2, 3],
      emptyPages: [],
    };
    expect(fileResultNotes({ ocr }, 'en', t)).toEqual([
      'Text read with 87% confidence.',
      'Please check these pages, the reading is uncertain: 2, 3.',
    ]);
    // Text taken from the file itself was not "read", so it has no confidence to report.
    expect(
      fileResultNotes({ ocr: { ...ocr, recognisedPages: 0, lowConfidencePages: [] } }, 'en', t),
    ).toEqual([]);
  });

  it('leaves doubtful cells to the reply text: an older stored card that still has them says nothing extra', () => {
    const ocr = {
      confidence: 91,
      recognisedPages: 1,
      numbersToCheck: { count: 3, places: ['B2'] },
    };
    expect(fileResultNotes({ ocr }, 'en', t)).toEqual(['Text read with 91% confidence.']);
    expect(
      fileResultNotes({ ocr: { numbersToCheck: { count: 3, places: ['B2'] } } }, 'en', t),
    ).toEqual([]);
  });

  it('reports skipped rows and what a project check did not cover', () => {
    const notes = fileResultNotes(
      {
        skippedRows: 4,
        project: {
          parsed: ['a.js'],
          notChecked: ['b.rs'],
          scripts: [],
          installHooks: ['package.json'],
        },
      },
      'en',
      t,
    );
    expect(notes).toEqual([
      'Rows left out because they had no valid number: 4',
      'Files parsed and links checked; not installed or run.',
      'Syntax not checked: b.rs',
      'Runs on install: package.json',
    ]);
  });

  it('names the time zone a calendar file uses', () => {
    const info = { notes: ['timeZoneUsed'], timeZones: ['Africa/Cairo', 'Europe/Berlin'] };
    expect(fileResultNotes(info, 'en', t)).toEqual([
      'Time zone used: Africa/Cairo, Europe/Berlin.',
    ]);
  });

  it('drops a note it does not know or cannot fill', () => {
    expect(fileResultNotes({ notes: ['brand_new', 'timeZoneUsed'] }, 'en', t)).toEqual([]);
    expect(fileResultNotes(undefined, 'en', t)).toEqual([]);
  });

  it('shortens a long list of names', () => {
    const files = Array.from({ length: 20 }, (_, index) => `f${String(index)}.rs`);
    const [note] = fileResultNotes({ project: { notChecked: files } }, 'en', t);
    expect(note).toContain('f7.rs');
    expect(note).not.toContain('f8.rs');
    expect(note).toContain('…');
  });
});

describe('readFileDelete', () => {
  const items = [{ fileId: 'f1', filename: 'a.pdf', sizeBytes: 10, extractedFiles: 2 }];

  it('reads the exact list', () => {
    expect(readFileDelete({ fileDelete: { status: 'NEEDS_CONFIRM', items } })).toEqual({
      status: FileDeleteStatus.NEEDS_CONFIRM,
      items,
      deleted: [],
      failed: [],
    });
  });

  it('offers no confirm without a list of files', () => {
    expect(readFileDelete({ fileDelete: { status: 'NEEDS_CONFIRM', items: [] } })).toBeNull();
    expect(readFileDelete({ fileDelete: { status: 'SOMETHING', items } })).toBeNull();
  });

  it('names what was and was not deleted', () => {
    const base = { items: [], deleted: ['a.pdf', 'b.pdf'], failed: ['c.pdf'] };
    expect(fileDeleteOutcomeText({ ...base, status: FileDeleteStatus.DELETED }, t)).toBe(
      'Deleted: a.pdf, b.pdf.',
    );
    expect(fileDeleteOutcomeText({ ...base, status: FileDeleteStatus.PARTIAL }, t)).toContain(
      'c.pdf',
    );
    expect(fileDeleteOutcomeText({ ...base, status: FileDeleteStatus.CANCELLED }, t)).toBe(
      'Nothing was deleted.',
    );
  });
});

describe('sending a file', () => {
  it('reads only a known channel', () => {
    expect(readFileSend({ fileSend: { fileId: 'f1', channel: 'EMAIL' } })).toEqual({
      fileId: 'f1',
      channel: FileSendChannel.EMAIL,
    });
    expect(readFileSend({ fileSend: { fileId: 'f1', channel: 'SLACK' } })).toBeNull();
  });

  it('gives the size limit when the server sent it', () => {
    const error = new ApiClientError({
      message: '',
      status: 413,
      code: 'LIMIT_EXCEEDED',
      limit: 20,
    });
    expect(fileSendErrorText(error, 'STORAGE_FAILED', t)).toContain('20 MB');
    const bare = new ApiClientError({ message: '', status: 413, code: 'LIMIT_EXCEEDED' });
    expect(fileSendErrorText(bare, 'STORAGE_FAILED', t)).toBe(
      'This is over the size or length limit.',
    );
  });

  it('never calls a lost answer a plain failure', () => {
    expect(fileSendErrorText(new Error('timeout'), 'DELIVERY_UNCERTAIN', t)).toContain(
      'could not confirm',
    );
  });

  it('opens only https links', () => {
    expect(safeWebLink('https://drive.google.com/x')).toBe('https://drive.google.com/x');
    expect(safeWebLink('javascript:alert(1)')).toBeNull();
    expect(safeWebLink('nonsense')).toBeNull();
    expect(safeWebLink(null)).toBeNull();
  });
});
