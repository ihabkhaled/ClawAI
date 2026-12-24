import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { LinkFileFormat, Permission } from '@claw/shared-types';

import { extractTextFromDocument } from '../../../../common/utilities/document-text.utility';
import { fileSlots } from '../../__tests__/support/file-slots.helper';
import { LinkFileService } from '../link-file.service';

const state = vi.hoisted(() => ({ whileInUse: (): void => undefined }));

// Both stop where a crash would hit: the scratch folder is there, with the user's file in it.
vi.mock('../../../../common/utilities/seven-zip.utility', () => ({
  createSevenZipArchive: () => {
    state.whileInUse();
    return Promise.resolve({ exitCode: 2 });
  },
}));
vi.mock('../../../../common/utilities/ooxml-parser.utility', () => ({
  extractTextFromDocxBounded: () => {
    state.whileInUse();
    return Promise.resolve('text');
  },
}));

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
let temporary = '';
let used: string[] = [];

function createService(): LinkFileService {
  const entitlements = {
    getEntitlements: () => Promise.resolve({ isAdmin: false, permissions: [Permission.FILES_USE] }),
  };
  return new LinkFileService(
    {
      scanBeforeUse: () => Promise.resolve(),
      readOwnedFile: () =>
        Promise.resolve({ filename: 'a.docx', mimeType: DOCX, buffer: Buffer.from('PK') }),
    } as never,
    { get: (definition: { default: unknown }) => definition.default } as never,
    entitlements as never,
    fileSlots(entitlements as never),
  );
}

beforeEach(() => {
  temporary = mkdtempSync(join(tmpdir(), 'claw-scratch-spec-'));
  for (const variable of ['TMPDIR', 'TEMP', 'TMP']) {
    vi.stubEnv(variable, temporary);
  }
  used = [];
  state.whileInUse = (): void => {
    used = readdirSync(temporary);
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(temporary, { recursive: true, force: true });
});

describe('a crash while a file is in a scratch folder', () => {
  it.each([
    [
      'packing a zip',
      (service: LinkFileService) =>
        service.deliver({ userId: 'u1', fileId: 'f1', format: LinkFileFormat.ZIP }),
    ],
    ['reading a document', () => extractTextFromDocument('.docx', Buffer.from('PK'))],
  ])('%s: the next start removes it, and nothing of another replica', async (_what, work) => {
    await work(createService());
    expect(used).toHaveLength(1);
    expect(readdirSync(temporary)).toEqual([]);

    // Put back, as a killed process would have left it, beside one another replica is using.
    const elsewhere = `${used[0]?.split('-').slice(0, 2).join('-') ?? ''}-another-host-1-aB3xYz`;
    for (const name of [...used, elsewhere]) {
      mkdirSync(join(temporary, name));
      writeFileSync(join(temporary, name, 'private.docx'), 'PK');
    }
    await createService().onModuleInit();

    expect(readdirSync(temporary)).toEqual([elsewhere]);
  });
});
