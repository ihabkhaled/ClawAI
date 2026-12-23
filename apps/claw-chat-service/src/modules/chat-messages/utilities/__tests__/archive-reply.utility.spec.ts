import { ArchiveResultCode } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import type { ArchiveOperationResponse } from '../../types/archive-turn.types';
import { buildArchiveReply } from '../archive-reply.utility';

const RESULT: ArchiveOperationResponse = {
  code: ArchiveResultCode.DELIVERED,
  sourceFilename: 'project.zip',
  fileCount: 2,
  skippedCount: 1,
  skipped: [{ path: 'bad.exe', status: 'REFUSED' }],
  sourcePasswordIndex: null,
  sourceLocked: false,
  output: { fileId: 'a', filename: 'orders.csv', sizeBytes: 3, encrypted: false },
};

describe('the reply about an archive that was taken apart', () => {
  it('names and hands over every file, and still says what was left out', () => {
    const output = { ...RESULT.output, others: [{ fileId: 'b', filename: 'عقد.docx' }] };
    const made = buildArchiveReply({ ...RESULT, output } as never, 'project.zip', 5);

    expect(made.metadata).toMatchObject({
      deliveredFileIds: ['a', 'b'],
      archiveResult: { outputName: 'orders.csv, عقد.docx' },
    });
    expect(made.response.content).toBe(
      'Here are the 2 files from project.zip, byte for byte: orders.csv, عقد.docx. Left out (unsafe, too large or unreadable): 1 — bad.exe.',
    );
  });

  it('says one file as before', () => {
    const made = buildArchiveReply(RESULT, 'project.zip', 5);
    expect(made.metadata).toMatchObject({ deliveredFileIds: ['a'] });
    expect(made.response.content).toContain('Here is orders.csv, taken from project.zip');
  });
});
