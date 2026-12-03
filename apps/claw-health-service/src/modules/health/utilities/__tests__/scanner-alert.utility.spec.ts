import { ServiceStatus } from '@claw/shared-types';

import {
  SCANNER_ALERT_EMPTY_TRACK,
  SCANNER_ALERT_TARGETS,
} from '../../constants/scanner-alert.constants';
import { DEPENDENCY_PROBES } from '../../constants/health.constants';
import { ScannerNotice } from '../../enums/scanner-notice.enum';
import { type ServiceHealthResult } from '../../types/health.types';
import { type ScannerTrack } from '../../types/scanner-alert.types';
import {
  buildScannerMail,
  dueScannerNotice,
  readScannerRow,
  trackScannerReading,
} from '../scanner-alert.utility';

const STEP_MS = 30_000;
const MINUTE = 60_000;

function row(name: string, up: boolean): ServiceHealthResult {
  return {
    name,
    status: up ? ServiceStatus.UP : ServiceStatus.DOWN,
    responseTimeMs: null,
    error: null,
  };
}

/** Feeds one reading every 30 s and returns the minute each notice first became due. */
function run(readings: readonly boolean[]): Array<[ScannerNotice, number]> {
  let track: ScannerTrack = SCANNER_ALERT_EMPTY_TRACK;
  let last: ScannerNotice | null = null;
  const due: Array<[ScannerNotice, number]> = [];
  for (const [index, isUp] of readings.entries()) {
    const now = index * STEP_MS;
    track = trackScannerReading(track, isUp, now);
    const notice = dueScannerNotice(track, isUp, now);
    if (notice !== null && notice !== last) {
      due.push([notice, now / MINUTE]);
      last = notice;
    }
  }
  return due;
}

const minutes = (count: number, isUp: boolean): boolean[] =>
  Array.from({ length: (count * MINUTE) / STEP_MS }, () => isUp);

const downNotices = (readings: readonly boolean[]): number =>
  run(readings).filter(([notice]) => notice === ScannerNotice.DOWN).length;

describe('scanner alert thresholds', () => {
  it('ignores the daily single-sample blip after a signature reload', () => {
    expect(downNotices([...minutes(20, true), false, ...minutes(20, true)])).toBe(0);
  });

  it('ignores a reload that takes about 7 minutes', () => {
    expect(downNotices([...minutes(7, false), ...minutes(30, true)])).toBe(0);
  });

  it('ignores scattered blips a few minutes apart', () => {
    const blip = [false, ...minutes(4, true)];
    expect(downNotices([...blip, ...blip, ...blip, ...blip, ...blip, ...blip])).toBe(0);
  });

  it('alerts after 10 minutes down, not before', () => {
    expect(run(minutes(12, false))).toEqual([[ScannerNotice.DOWN, 10]]);
  });

  it('alerts on a crash loop that comes up for a moment between failures', () => {
    const loop = [false, false, false, true];
    const readings = Array.from({ length: 12 }, () => loop).flat();
    expect(downNotices(readings)).toBe(1);
  });

  it('reports recovery only after 10 minutes up', () => {
    expect(run([...minutes(12, false), ...minutes(12, true)])).toEqual([
      [ScannerNotice.DOWN, 10],
      [ScannerNotice.RECOVERED, 22],
    ]);
  });

  it('forgets a pending outage after a hole in the readings', () => {
    let track = trackScannerReading(SCANNER_ALERT_EMPTY_TRACK, false, 0);
    track = trackScannerReading(track, false, 60 * MINUTE);
    expect(dueScannerNotice(track, false, 60 * MINUTE)).toBeNull();
    expect(track.downSinceMs).toBe(60 * MINUTE);
  });
});

describe('readScannerRow', () => {
  const [upload, , signatures] = SCANNER_ALERT_TARGETS;

  it('treats a missing row as not measured, never as down', () => {
    expect(upload && readScannerRow(upload, [])).toBeNull();
  });

  it('reads up and down', () => {
    expect(upload && readScannerRow(upload, [row('clamav', true)])).toBe(true);
    expect(upload && readScannerRow(upload, [row('clamav', false)])).toBe(false);
  });

  it('measures signature age only while the scanner itself is up', () => {
    const stale = row('highlight-clamav-signatures', false);
    expect(
      signatures && readScannerRow(signatures, [row('highlight-clamav', false), stale]),
    ).toBeNull();
    expect(signatures && readScannerRow(signatures, [row('highlight-clamav', true), stale])).toBe(
      false,
    );
  });

  it('watches only rows the dependency probes publish', () => {
    const published = new Set(DEPENDENCY_PROBES.map((probe) => probe.name));
    for (const target of SCANNER_ALERT_TARGETS) {
      expect(published.has(target.row)).toBe(true);
    }
  });

  it('watches every ClamAV row the probes publish', () => {
    const scannerRows = DEPENDENCY_PROBES.filter((probe) => probe.name.includes('clamav')).map(
      (probe) => probe.name,
    );
    expect(SCANNER_ALERT_TARGETS.map((target) => target.row)).toEqual(scannerRows);
  });
});

describe('buildScannerMail', () => {
  const [target] = SCANNER_ALERT_TARGETS;

  it('says what is down, since when, the effect and the runbook, with no internal host', () => {
    const mail =
      target &&
      buildScannerMail(
        target,
        ScannerNotice.DOWN,
        '2026-12-03T00:00:00.000Z',
        Date.parse('2026-12-03T00:10:00.000Z'),
        'https://example.test',
      );
    expect(mail?.subject).toBe('ClawAI ALERT: Upload virus scanner (file-service ClamAV)');
    expect(mail?.text).toContain('Down for: 10 minutes');
    expect(mail?.text).toContain('runbook-clamav-unreachable.md');
    expect(mail?.text).not.toMatch(/3310|claw-clamav|file-service:4006/);
  });

  it('writes the recovery notice', () => {
    const mail =
      target && buildScannerMail(target, ScannerNotice.RECOVERED, 'not a date', 0, undefined);
    expect(mail?.subject).toContain('recovered');
    expect(mail?.text).toContain('Outage lasted about: unknown');
  });
});
