import { describe, expect, it } from 'vitest';
import { LogTamperDetector } from '../log-tamper.detector';

const config = { tamperGapMs: 60_000 };

describe('LogTamperDetector', () => {
  it('stays quiet on a normal, contiguous, in-order timeline', () => {
    const detector = new LogTamperDetector(config);
    const base = Date.parse('2026-12-05T00:00:00Z');
    expect(detector.observeLine('/var/log/app.log', 1, base, base)).toBeNull();
    expect(detector.observeLine('/var/log/app.log', 2, base + 1_000, base + 1_000)).toBeNull();
    expect(detector.observeLine('/var/log/app.log', 3, base + 2_000, base + 2_000)).toBeNull();
  });

  it('flags a large gap between consecutive lines as suspicious', () => {
    const detector = new LogTamperDetector(config);
    const base = Date.parse('2026-12-05T00:00:00Z');
    detector.observeLine('/var/log/app.log', 1, base, base);
    const finding = detector.observeLine(
      '/var/log/app.log',
      2,
      base + 10 * 60_000,
      base + 10 * 60_000,
    );
    expect(finding).not.toBeNull();
    expect(finding?.severity).toBe('suspicious');
    expect(finding?.kind).toBe('log-tamper-log-gap');
  });

  it('flags a timestamp that moves backwards as suspicious', () => {
    const detector = new LogTamperDetector(config);
    const base = Date.parse('2026-12-05T00:00:00Z');
    detector.observeLine('/var/log/app.log', 1, base, base);
    const finding = detector.observeLine('/var/log/app.log', 2, base - 30_000, base + 1_000);
    expect(finding).not.toBeNull();
    expect(finding?.severity).toBe('suspicious');
    expect(finding?.kind).toBe('log-tamper-out-of-order-timestamp');
  });

  it('flags a file that shrank between reads as suspicious truncation', () => {
    const detector = new LogTamperDetector(config);
    detector.observeFileSize('/var/log/app.log', 10_000, 0);
    const finding = detector.observeFileSize('/var/log/app.log', 100, 1_000);
    expect(finding).not.toBeNull();
    expect(finding?.severity).toBe('suspicious');
    expect(finding?.kind).toBe('log-tamper-log-truncation');
  });

  it('escalates to confirmed-threat when a gap and a truncation co-occur', () => {
    const detector = new LogTamperDetector(config);
    const base = Date.parse('2026-12-05T00:00:00Z');
    detector.observeLine('/var/log/app.log', 1, base, base);
    detector.observeFileSize('/var/log/app.log', 10_000, base);

    // A gap arrives, then a truncation, both within the tamper window (wall-clock `now`).
    const gapFinding = detector.observeLine(
      '/var/log/app.log',
      2,
      base + 10 * 60_000,
      base + 1_000,
    );
    expect(gapFinding?.severity).toBe('suspicious');

    const truncationFinding = detector.observeFileSize('/var/log/app.log', 10, base + 2_000);
    expect(truncationFinding).not.toBeNull();
    expect(truncationFinding?.severity).toBe('confirmed-threat');
    expect(truncationFinding?.kind).toBe('log-tamper-multi-signal');
  });

  it('tracks tamper state independently per file', () => {
    const detector = new LogTamperDetector(config);
    const base = Date.parse('2026-12-05T00:00:00Z');
    detector.observeLine('/var/log/a.log', 1, base, base);
    // A fresh file with no prior state should not be flagged just because another file has history.
    const finding = detector.observeLine(
      '/var/log/b.log',
      1,
      base + 10 * 60_000,
      base + 10 * 60_000,
    );
    expect(finding).toBeNull();
  });
});
