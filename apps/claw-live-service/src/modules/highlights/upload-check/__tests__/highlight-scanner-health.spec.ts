// The scanner's own health (ADR-259 amendment). The isolated worker asks clamd `zVERSION` over the path it already
// has, writes ONE row, and live-service's `/health` reads that row. Nothing new can reach the scanner.

import { HighlightClamdClient } from '../clients/highlight-clamd.client';
import { HighlightClamdFailure } from '../constants/highlight-upload-check.constants';
import { HighlightScannerHealthReporterService } from '../services/highlight-scanner-health-reporter.service';
import {
  highlightScannerHealthReport,
  parseHighlightClamdVersion,
} from '../utilities/highlight-scanner-health.utility';
import { AppConfig } from '../../../../app/config/app.config';
import { LiveRole } from '../../../../common/enums/live-role.enum';
import { type FakeClamd, FakeClamdMode, startFakeClamd } from './support/fake-clamd';

const NOW = Date.UTC(2026, 11, 3, 12, 0, 0);
const HOUR = 3_600_000;
const VERSION = 'ClamAV 1.5.5/27840/Wed Dec  2 08:23:05 2026\0';

describe('parseHighlightClamdVersion', () => {
  it('reads the signature version and its build time (the container runs in UTC)', () => {
    expect(parseHighlightClamdVersion(VERSION)).toEqual({
      signatureVersion: 27_840,
      signatureBuiltAt: new Date(Date.UTC(2026, 11, 2, 8, 23, 5)),
    });
  });

  it('is a scanner with no known signatures when clamd answers its program version only', () => {
    expect(parseHighlightClamdVersion('ClamAV 1.5.5\0')).toEqual({
      signatureVersion: null,
      signatureBuiltAt: null,
    });
  });

  it.each(['', 'PONG\0', 'stream: OK\0', 'hello there'])('is not clamd: %j', (reply) => {
    expect(parseHighlightClamdVersion(reply)).toBeNull();
  });
});

describe('highlightScannerHealthReport', () => {
  const row = (
    over: Partial<{ reachable: boolean; ageHours: number | null; checked: number }>,
  ) => ({
    reachable: over.reachable ?? true,
    signatureBuiltAt: over.ageHours === null ? null : new Date(NOW - (over.ageHours ?? 5) * HOUR),
    checkedAt: new Date(NOW - (over.checked ?? 30_000)),
  });
  const production = { production: true, scanSkipped: false };

  it('is up and fresh, with the signature age in seconds', () => {
    expect(highlightScannerHealthReport(row({}), NOW, production)).toEqual({
      services: { highlightClamav: 'up', highlightClamavSignatures: 'up' },
      scannerSignatureAgeSeconds: 18_000,
    });
  });

  it('keeps signatures up at exactly two days and warns one second later', () => {
    expect(highlightScannerHealthReport(row({ ageHours: 48 }), NOW, production).services).toEqual({
      highlightClamav: 'up',
      highlightClamavSignatures: 'up',
    });
    expect(
      highlightScannerHealthReport(row({ ageHours: 48 + 1 / 3600 }), NOW, production).services,
    ).toEqual({ highlightClamav: 'up', highlightClamavSignatures: 'down' });
  });

  it('never calls unknown signatures fresh', () => {
    expect(highlightScannerHealthReport(row({ ageHours: null }), NOW, production)).toEqual({
      services: { highlightClamav: 'up', highlightClamavSignatures: 'down' },
    });
  });

  it.each([
    ['unreachable', row({ reachable: false })],
    ['no longer reported by the worker', row({ checked: 6 * 60_000 })],
  ])('is down when the scanner is %s', (_name, stored) => {
    expect(highlightScannerHealthReport(stored, NOW, production)).toEqual({
      services: { highlightClamav: 'down', highlightClamavSignatures: 'down' },
    });
  });

  // The worker's role writes checked_at: a time ahead of this clock would otherwise stay "fresh" for ever.
  it('trusts a heartbeat a little ahead of this clock and not one beyond the skew', () => {
    expect(
      highlightScannerHealthReport(row({ checked: -60_000 }), NOW, production).services,
    ).toEqual({ highlightClamav: 'up', highlightClamavSignatures: 'up' });
    expect(highlightScannerHealthReport(row({ checked: -61_000 }), NOW, production)).toEqual({
      services: { highlightClamav: 'down', highlightClamavSignatures: 'down' },
    });
  });

  it('is not measured while the worker has never written a row', () => {
    expect(highlightScannerHealthReport(null, NOW, production)).toEqual({});
  });

  it('is disabled, not an outage, where development runs no scanner', () => {
    const disabled = {
      services: { highlightClamav: 'disabled', highlightClamavSignatures: 'disabled' },
    };
    const development = { production: false, scanSkipped: false };
    expect(highlightScannerHealthReport(row({ reachable: false }), NOW, development)).toEqual(
      disabled,
    );
    expect(
      highlightScannerHealthReport(null, NOW, { production: false, scanSkipped: true }),
    ).toEqual(disabled);
  });
});

describe('HighlightClamdClient.version', () => {
  let server: FakeClamd | undefined;
  afterEach(async () => {
    await server?.close();
    server = undefined;
  });
  const client = async (mode: FakeClamdMode, idleTimeoutMs?: number) => {
    server = await startFakeClamd(mode);
    return new HighlightClamdClient({ host: '127.0.0.1', port: server.port, idleTimeoutMs });
  };

  it('asks zVERSION and returns the whole reply', async () => {
    await expect((await client(FakeClamdMode.SCAN)).version()).resolves.toBe(server?.versionReply);
  });

  it.each([
    [FakeClamdMode.SILENT, HighlightClamdFailure.TIMEOUT],
    [FakeClamdMode.LONG_REPLY, HighlightClamdFailure.PROTOCOL],
  ])('has no answer from a %s scanner', async (mode, failure) => {
    await expect((await client(mode, 200)).version()).rejects.toMatchObject({ failure });
  });
});

describe('HighlightScannerHealthReporterService', () => {
  const config = (over: Record<string, unknown> = {}) =>
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      NODE_ENV: 'production',
      LIVE_ROLE: LiveRole.HIGHLIGHT_WORKER,
      HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP: false,
      ...over,
    } as ReturnType<typeof AppConfig.get>);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const reporter = (version: () => Promise<string>) => {
    const save = vi.fn().mockResolvedValue(undefined);
    const service = new HighlightScannerHealthReporterService(
      { version } as never,
      { save } as never,
    );
    return { service, save };
  };

  it('writes what clamd said about itself', async () => {
    config();
    const { service, save } = reporter(() => Promise.resolve(VERSION));
    await service.report();
    expect(save).toHaveBeenCalledWith({
      reachable: true,
      signatureVersion: 27_840,
      signatureBuiltAt: new Date(Date.UTC(2026, 11, 2, 8, 23, 5)),
    });
  });

  const unreachable = { reachable: false, signatureVersion: null, signatureBuiltAt: null };

  // One failed or slow zVERSION must not show the scanner Down for a minute: it takes two in a row.
  it.each([
    ['does not answer', () => Promise.reject(new Error('connect ECONNREFUSED 10.0.0.9:3310'))],
    ['is not clamd', () => Promise.resolve('hello')],
  ])('writes unreachable only when the scanner %s twice in a row', async (_name, version) => {
    config();
    const { service, save } = reporter(version);
    await expect(service.report()).resolves.toBeUndefined();
    expect(save).not.toHaveBeenCalled();
    await expect(service.report()).resolves.toBeUndefined();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(unreachable);
  });

  it('forgets a single miss once the scanner answers again', async () => {
    config();
    const version = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(VERSION)
      .mockRejectedValueOnce(new Error('timeout'));
    const { service, save } = reporter(version);
    await service.report();
    await service.report();
    await service.report();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ reachable: true }));
  });

  it('survives a database that refuses the write', async () => {
    config();
    const { service, save } = reporter(() => Promise.resolve(VERSION));
    save.mockRejectedValue(new Error('permission denied'));
    await expect(service.report()).resolves.toBeUndefined();
  });

  it.each([
    ['the API role', { LIVE_ROLE: LiveRole.API }],
    [
      'a development stack that skips the scan',
      { NODE_ENV: 'development', LIVE_ROLE: LiveRole.ALL, HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP: true },
    ],
  ])('asks nothing in %s', async (_name, over) => {
    config(over);
    const version = vi.fn().mockResolvedValue(VERSION);
    const { service, save } = reporter(version);
    service.onApplicationBootstrap();
    await Promise.resolve();
    service.onModuleDestroy();
    expect(version).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
});
