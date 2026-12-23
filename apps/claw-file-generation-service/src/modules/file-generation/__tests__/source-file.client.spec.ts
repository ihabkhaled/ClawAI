import { FileErrorCode, FileFormat } from '@claw/shared-types';
import axios, { AxiosError, type AxiosResponse } from 'axios';

import { SourceFileClient } from '../clients/source-file.client';

const meta = (extra: Record<string, unknown> = {}) => ({
  data: {
    userId: 'u1',
    filename: 'My report.docx',
    sizeBytes: 4,
    retentionExpiresAt: null,
    ...extra,
  },
});

function load(...answers: unknown[]) {
  const get = vi.spyOn(axios, 'get');
  for (const answer of answers) {
    if (answer instanceof Error) {
      get.mockRejectedValueOnce(answer);
    } else {
      get.mockResolvedValueOnce(answer);
    }
  }
  const work = new SourceFileClient().load('f/1', 'u1', () => 10, new AbortController().signal);
  return { get, work };
}

const failure = (status: number) =>
  new AxiosError('no', 'ERR_BAD_REQUEST', undefined, undefined, { status } as AxiosResponse);

describe('SourceFileClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads an owned file, with the id escaped and the size bounded', async () => {
    const { get, work } = load(meta(), { data: new Uint8Array([1, 2, 3, 4]).buffer });

    await expect(work).resolves.toEqual({
      bytes: Buffer.from([1, 2, 3, 4]),
      format: FileFormat.DOCX,
    });
    expect(get.mock.calls[1]?.[0]).toContain('/download-internal/f%2F1');
    expect(get.mock.calls[1]?.[1]).toMatchObject({ maxContentLength: 10 });
  });

  it.each([
    ['somebody else owns it', [meta({ userId: 'u2' })], FileErrorCode.SOURCE_MISSING],
    ['it is gone', [failure(404)], FileErrorCode.SOURCE_MISSING],
    ['file-service is down', [new AxiosError('refused')], FileErrorCode.ENGINE_UNAVAILABLE],
    [
      'its time is up',
      [meta({ retentionExpiresAt: '2020-01-01T00:00:00.000Z' })],
      FileErrorCode.EXPIRED,
    ],
    ['nothing reads it', [meta({ filename: 'tool.exe' })], FileErrorCode.UNSUPPORTED_SOURCE],
    ['it is too big', [meta({ sizeBytes: 11 })], FileErrorCode.LIMIT_EXCEEDED],
  ])('refuses when %s and asks for no bytes', async (_name, answers, code) => {
    const { get, work } = load(...answers);

    await expect(work).rejects.toMatchObject({ code });
    expect(get).toHaveBeenCalledTimes(1);
  });
});
