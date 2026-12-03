import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ScannerUtility from '../../../common/utilities/clamav-scanner.utility';
import { ClamScanOutcome } from '../../../common/enums/clam-scan-outcome.enum';
import { ClamavSocketError } from '../../../common/errors/clamav-socket.error';
import { sendInstreamStream } from '../../../common/utilities/clamav-scanner.utility';
import { AppConfig } from '../../../app/config/app.config';
import { ClamavClient } from '../clamav.client';

vi.mock('../../../common/utilities/clamav-scanner.utility', async (importOriginal) => {
  const actual = await importOriginal<typeof ScannerUtility>();
  return { ...actual, sendInstreamStream: vi.fn() };
});
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn() },
}));

const config = (enabled: boolean): ReturnType<typeof AppConfig.get> =>
  ({ CLAMAV_ENABLED: enabled, CLAMAV_HOST: 'clamav', CLAMAV_PORT: 3310 }) as ReturnType<
    typeof AppConfig.get
  >;
async function* body(...sizes: number[]): AsyncGenerator<Buffer> {
  for (const size of sizes) {
    yield Buffer.alloc(size);
  }
}
const options = (expectedBytes: number): { signal: AbortSignal; expectedBytes: number } => ({
  signal: new AbortController().signal,
  expectedBytes,
});

describe('ClamavClient.scanStream', () => {
  const send = vi.mocked(sendInstreamStream);
  let lines: string[];

  beforeEach(() => {
    send.mockReset();
    vi.mocked(AppConfig.get).mockReturnValue(config(true));
    lines = [];
    const record = (message: unknown): void => {
      lines.push(String(message));
    };
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(record);
    }
  });
  afterEach(() => vi.restoreAllMocks());

  it('is CLEAN for OK', async () => {
    send.mockResolvedValue('stream: OK');
    await expect(new ClamavClient().scanStream(body(1), options(1))).resolves.toEqual({
      clean: true,
      outcome: ClamScanOutcome.CLEAN,
      reason: 'clean',
    });
  });

  it('is INFECTED for FOUND without keeping the signature name, in the result or in a log', async () => {
    send.mockResolvedValue('stream: Win.Test.Secret-Signature-42 FOUND');
    const result = await new ClamavClient().scanStream(body(1), options(1));
    expect(result).toEqual({ clean: false, outcome: ClamScanOutcome.INFECTED, reason: 'infected' });
    expect(lines.join(' ')).not.toContain('Secret-Signature');
  });

  it('is UNEXPECTED for any other reply, without its words', async () => {
    send.mockResolvedValue('INSTREAM size limit exceeded. ERROR');
    const result = await new ClamavClient().scanStream(body(1), options(1));
    expect(result).toEqual({
      clean: false,
      outcome: ClamScanOutcome.UNEXPECTED,
      reason: 'unexpected_response',
    });
    expect(lines.join(' ')).not.toContain('size limit');
  });

  it('is UNAVAILABLE once for every failure of clamd, transient or not, and never retries', async () => {
    for (const code of ['ECONNREFUSED', 'ETIMEDOUT', 'CLAMAV_EMPTY_REPLY', 'EPROTO', 'UNKNOWN']) {
      send.mockReset();
      send.mockRejectedValue(new ClamavSocketError(code, 'no'));
      const result = await new ClamavClient().scanStream(body(1), options(1));
      expect(result).toMatchObject({ clean: false, outcome: ClamScanOutcome.UNAVAILABLE });
      expect(send).toHaveBeenCalledTimes(1);
    }
  });

  it("rethrows what is the caller's doing: too long, too short, the sender left", async () => {
    for (const code of [
      'CLAMAV_STREAM_TOO_LARGE',
      'CLAMAV_STREAM_SHORT',
      'CLAMAV_STREAM_SOURCE_CLOSED',
    ]) {
      send.mockReset();
      send.mockRejectedValue(new ClamavSocketError(code, 'caller'));
      await expect(new ClamavClient().scanStream(body(1), options(1))).rejects.toMatchObject({
        code,
      });
    }
  });

  describe('with ClamAV switched off (development only)', () => {
    beforeEach(() => vi.mocked(AppConfig.get).mockReturnValue(config(false)));

    it('reads the body and passes it, sending nothing', async () => {
      const result = await new ClamavClient().scanStream(body(5, 5), options(10));
      expect(result).toMatchObject({ clean: true, outcome: ClamScanOutcome.DISABLED });
      expect(send).not.toHaveBeenCalled();
    });

    it('still refuses a body longer or shorter than it declared', async () => {
      await expect(new ClamavClient().scanStream(body(11), options(10))).rejects.toMatchObject({
        code: 'CLAMAV_STREAM_TOO_LARGE',
      });
      await expect(new ClamavClient().scanStream(body(9), options(10))).rejects.toMatchObject({
        code: 'CLAMAV_STREAM_SHORT',
      });
    });
  });
});
