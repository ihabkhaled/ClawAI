import { Readable } from 'node:stream';

import { vi } from 'vitest';

import { exportFileSchema, generateFileSchema } from '../dto/generate-file.dto';
import { FileGenerationService } from '../services/file-generation.service';

// Rows of the next release (the file studio), met after a rollback to this one: they are read, listed and downloaded
// as they are, and this release neither makes such a file nor writes over one.
vi.mock('../managers/file-execution.manager');

const NOW = new Date('2026-12-22T12:00:00.000Z');

function build(row: Record<string, unknown>) {
  const generation = {
    id: 'gen-1',
    userId: 'owner',
    content: 'BEGIN:VCALENDAR',
    format: 'ICS',
    kind: 'NICHE',
    filename: 'plan.ics',
    status: 'COMPLETED',
    createdAt: NOW,
    assets: [],
    ...row,
  };
  const repo = {
    findById: vi.fn().mockResolvedValue(generation),
    findAsset: vi.fn().mockResolvedValue({
      id: 'asset-1',
      storageKey: 'stored-1',
      mimeType: 'text/calendar',
      sizeBytes: 9,
      expiresAt: null,
      expiredAt: null,
    }),
    updateStatus: vi.fn().mockResolvedValue(generation),
    createEvent: vi.fn(),
  };
  const files = {
    openStoredFile: vi.fn().mockResolvedValue(Readable.from(['x'])),
    convert: vi.fn().mockRejectedValue(new Error('stop here')),
  };
  const service = new FileGenerationService(
    repo as never,
    files as never,
    { publish: vi.fn() } as never,
    { publish: vi.fn() } as never,
  );
  return { service, repo };
}

describe('rows of the next release', () => {
  it.each([
    ['ICS', 'plan.ics'],
    ['EPUB', 'plan.epub'],
    ['PNG', 'plan.png'],
  ])('a %s file downloads under its own ending', async (format, filename) => {
    const { service } = build({ format, filename });
    const file = await service.openAssetForUser('gen-1', 'asset-1', 'owner', NOW);
    expect(file.filename).toBe(filename);
    expect(file.unicodeFilename).toBe(filename);
  });

  // The content of these is a specification or needs another renderer. Trying would only turn a finished file into a
  // failed one, or write the specification into it.
  it.each([
    ['a format this release cannot write', { format: 'RTF', kind: 'DOCUMENT' }],
    ['a project, in a format it can write', { format: 'ZIP', kind: 'PROJECT' }],
    ['a calendar', {}],
  ])('refuses to make %s again and leaves the row alone', async (_what, row) => {
    const { service, repo } = build(row);
    const refusal = { code: 'FILE_CONTENT_UNAVAILABLE', status: 409 };
    await expect(service.rebuildForUser('gen-1', 'owner')).rejects.toMatchObject(refusal);
    await expect(service.retryGenerationForUser('gen-1', 'owner')).rejects.toMatchObject(refusal);
    await expect(service.retryGeneration('gen-1')).rejects.toMatchObject(refusal);
    expect(repo.updateStatus).not.toHaveBeenCalled();
  });

  it('still makes its own documents again', async () => {
    const { service, repo } = build({ format: 'PDF', kind: 'DOCUMENT', filename: 'plan.pdf' });
    await service.rebuildForUser('gen-1', 'owner');
    await service.retryGenerationForUser('gen-1', 'owner');
    expect(repo.updateStatus).toHaveBeenCalledWith('gen-1', 'QUEUED', expect.anything());
  });
});

describe('what this release accepts', () => {
  const request = { content: '# Hi', prompt: 'make it', provider: 'P', model: 'M', userId: 'u1' };

  it.each(['ICS', 'VCF', 'SRT', 'VTT', 'IPYNB', 'TEX', 'EPUB', 'STL', 'ODT', 'RTF', 'PNG', 'SVG'])(
    'refuses %s, which the database already knows',
    (format) => {
      expect(generateFileSchema.safeParse({ ...request, format }).success).toBe(false);
      expect(exportFileSchema.safeParse({ content: '# Hi', format }).success).toBe(false);
    },
  );

  it.each(['TXT', 'MD', 'PDF', 'DOCX', 'CSV', 'JSON', 'HTML', 'XLSX', 'PPTX', 'ZIP'])(
    'accepts %s as before',
    (format) => {
      expect(generateFileSchema.safeParse({ ...request, format }).success).toBe(true);
      expect(exportFileSchema.safeParse({ content: '# Hi', format }).success).toBe(true);
    },
  );
});
