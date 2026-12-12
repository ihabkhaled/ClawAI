import { Logger } from '@nestjs/common';
import { vi } from 'vitest';
import { FileSecurityManager } from '../file-security.manager';
import { type ClamavClient } from '../../../../infrastructure/clamav/clamav.client';
import { ClamScanOutcome } from '../../../../common/enums/clam-scan-outcome.enum';
import { ANTIVIRUS_UNAVAILABLE_REASON } from '../../../../common/constants/clamav.constants';
import { type ClamScanResult } from '../../types/file-security.types';

const PLAIN_TEXT = Buffer.from('hello world, just some text');

const clamavReturning = (result: ClamScanResult): Pick<ClamavClient, 'scan' | 'ping'> => ({
  scan: vi.fn().mockResolvedValue(result),
  ping: vi.fn(),
});

const unavailable: ClamScanResult = {
  clean: false,
  outcome: ClamScanOutcome.UNAVAILABLE,
  reason: ANTIVIRUS_UNAVAILABLE_REASON,
};

describe('FileSecurityManager antivirus outcome', () => {
  it('passes a clean text file', async () => {
    const manager = new FileSecurityManager(
      clamavReturning({
        clean: true,
        outcome: ClamScanOutcome.CLEAN,
        reason: 'clean',
      }) as ClamavClient,
    );
    const result = await manager.runAllChecks('notes.txt', 'text/plain', PLAIN_TEXT);
    expect(result).toMatchObject({ passed: true, antivirusUnavailable: false });
  });

  it('flags antivirusUnavailable when the scanner is the only failure', async () => {
    const manager = new FileSecurityManager(clamavReturning(unavailable) as ClamavClient);
    const result = await manager.runAllChecks('notes.txt', 'text/plain', PLAIN_TEXT);
    expect(result.passed).toBe(false);
    expect(result.antivirusUnavailable).toBe(true);
    expect(result.checks.find((c) => c.name === 'antivirus_scan')?.reason).toBe(
      ANTIVIRUS_UNAVAILABLE_REASON,
    );
  });

  it('does NOT flag antivirusUnavailable when another check also failed', async () => {
    const manager = new FileSecurityManager(clamavReturning(unavailable) as ClamavClient);
    const result = await manager.runAllChecks('evil.exe', 'text/plain', PLAIN_TEXT);
    expect(result.passed).toBe(false);
    expect(result.antivirusUnavailable).toBe(false);
  });

  it('an infected file is a rejection, not an outage', async () => {
    const manager = new FileSecurityManager(
      clamavReturning({
        clean: false,
        outcome: ClamScanOutcome.INFECTED,
        reason: 'Eicar',
      }) as ClamavClient,
    );
    const result = await manager.runAllChecks('notes.txt', 'text/plain', PLAIN_TEXT);
    expect(result).toMatchObject({ passed: false, antivirusUnavailable: false });
  });
});

describe('FileSecurityManager records every scan outcome for the scanner alert', () => {
  const record = (): { recordAntivirusScan: ReturnType<typeof vi.fn> } => ({
    recordAntivirusScan: vi.fn(),
  });

  it.each([
    [ClamScanOutcome.CLEAN, { clean: true, outcome: ClamScanOutcome.CLEAN, reason: 'clean' }],
    [ClamScanOutcome.INFECTED, { clean: false, outcome: ClamScanOutcome.INFECTED, reason: 'x' }],
    [ClamScanOutcome.UNAVAILABLE, unavailable],
  ])('counts %s once per scan', async (outcome, result) => {
    const metrics = record();
    const manager = new FileSecurityManager(
      clamavReturning(result) as ClamavClient,
      metrics as never,
    );

    await manager.runAllChecks('notes.txt', 'text/plain', PLAIN_TEXT);

    expect(metrics.recordAntivirusScan).toHaveBeenCalledTimes(1);
    expect(metrics.recordAntivirusScan).toHaveBeenCalledWith(outcome);
  });

  it('still counts the scan when another check also failed', async () => {
    const metrics = record();
    const manager = new FileSecurityManager(
      clamavReturning(unavailable) as ClamavClient,
      metrics as never,
    );

    await manager.runAllChecks('evil.exe', 'text/plain', PLAIN_TEXT);

    expect(metrics.recordAntivirusScan).toHaveBeenCalledWith(ClamScanOutcome.UNAVAILABLE);
  });
});

describe('FileSecurityManager.assertClean and the name-free logs (rule 73, ADR-262)', () => {
  const clean: ClamScanResult = { clean: true, outcome: ClamScanOutcome.CLEAN, reason: 'clean' };
  const infected: ClamScanResult = {
    clean: false,
    outcome: ClamScanOutcome.INFECTED,
    reason: 'Eicar-Test-Signature',
  };

  it('resolves for bytes that passed', async () => {
    const manager = new FileSecurityManager(clamavReturning(clean) as ClamavClient);
    await expect(
      manager.assertClean('notes.txt', 'text/plain', PLAIN_TEXT),
    ).resolves.toBeUndefined();
  });

  it('refuses an infected file with 422 and the reason, and never reaches a caller as clean', async () => {
    const manager = new FileSecurityManager(clamavReturning(infected) as ClamavClient);
    await expect(manager.assertClean('notes.txt', 'text/plain', PLAIN_TEXT)).rejects.toMatchObject({
      code: 'FILE_SECURITY_CHECK_FAILED',
      status: 422,
    });
  });

  it('refuses with a retryable 503 when only the scanner failed', async () => {
    const manager = new FileSecurityManager(clamavReturning(unavailable) as ClamavClient);
    await expect(manager.assertClean('notes.txt', 'text/plain', PLAIN_TEXT)).rejects.toMatchObject({
      code: 'ANTIVIRUS_UNAVAILABLE',
      status: 503,
    });
  });

  it('keeps the file name out of every log line, scanned, passed or refused', async () => {
    const manager = new FileSecurityManager(clamavReturning(infected) as ClamavClient);
    const lines: string[] = [];
    for (const level of ['log', 'warn', 'debug'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((message: unknown) => {
        lines.push(String(message));
      });
    }
    await manager.runAllChecks('secret-name.txt', 'text/plain', PLAIN_TEXT);
    await manager.runAllChecks('secret-name.exe', 'text/plain', PLAIN_TEXT);
    vi.restoreAllMocks();
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join(' | ')).not.toContain('secret-name');
  });
});
