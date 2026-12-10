import { describe, expect, it } from 'vitest';
import type { WatchdogEvent } from '../../../shared/event-bus';
import { classifyEventSeverity } from '../../../explorer/classify-severity';
import { classifyVerdict } from '../../../explorer/classify-verdict';
import { loadLogWatcherConfig } from '../config';
import { LogWatcherEngine } from '../log-watcher.engine';

/** The five requests of 2026-12-10, with documentation addresses. */
const TARGETS = [
  '/..%2F..%2F..%2F..%2F..%2F..%2Fetc%2Fpasswd',
  '/@fs/etc/passwd',
  '/@fs/etc/passwd?raw',
  '/@fs/etc/passwd?import&raw??',
  '/@fs/etc/passwd?raw??',
];

function accessLine(target: string, status: string, bytes = '146', ua = 'Mozilla/5.0'): string {
  return `192.0.2.7 - - [10/Dec/2026:02:26:37 +0000] "GET ${target} HTTP/1.1" ${status} ${bytes} "-" "${ua}" crawler=none verdict=none`;
}

function replay(lines: readonly string[]): WatchdogEvent[] {
  const events: WatchdogEvent[] = [];
  const engine = new LogWatcherEngine(loadLogWatcherConfig(), (event) => events.push(event));
  for (const [index, line] of lines.entries()) {
    engine.processLine({
      source: 'nginx-access',
      filePath: '/logs/access.log',
      line,
      seq: index + 1,
    });
  }
  return events;
}

describe('replaying a traversal scan', () => {
  it('says each one was refused at the edge, with status and bytes, and stays low', () => {
    const events = replay(TARGETS.map((target) => accessLine(target, '404')));
    expect(events).toHaveLength(TARGETS.length);
    for (const event of events) {
      expect(event.severity).toBe('suspicious');
      expect(event.rawEvidence['kind']).toBe('attack-signature');
      expect(event.rawEvidence['outcome']).toBe('refused-at-edge');
      expect(event.summary).toContain('refused at the edge (404, 146 bytes)');
      expect(classifyEventSeverity(event)).toBe('low');
      expect(classifyVerdict(event)).toBe('attack');
    }
  });

  it('makes every one a critical incident when it was served', () => {
    const events = replay(TARGETS.map((target) => accessLine(target, '200', '1830')));
    for (const event of events) {
      expect(event.severity).toBe('confirmed-threat');
      expect(event.rawEvidence['kind']).toBe('attack-served');
      expect(event.summary).toContain('SERVED (200, 1830 bytes)');
      expect(classifyEventSeverity(event)).toBe('critical');
      expect(classifyVerdict(event)).toBe('incident');
    }
  });

  it('reports an unreadable status as unknown and does not read it as safe', () => {
    const [event] = replay([accessLine('/@fs/etc/passwd', '-', '-')]);
    expect(event?.rawEvidence['outcome']).toBe('unknown');
    expect(event?.summary).toContain('unknown outcome (status unreadable)');
    expect(event && classifyEventSeverity(event)).toBe('medium');
  });

  it('asks for review when an injection reached the application', () => {
    const [event] = replay([accessLine('/en/search?q=<script>alert(1)</script>', '200', '5000')]);
    expect(event?.rawEvidence['kind']).toBe('attack-signature');
    expect(event?.summary).toContain('reached the application, needs review');
    expect(event && classifyEventSeverity(event)).toBe('medium');
  });

  it('raises nothing for a search for "../docs"', () => {
    expect(replay([accessLine('/en/search?q=..%2Fdocs', '200', '5000')])).toEqual([]);
  });

  it('does not call a repeated traversal in a search a served file read', () => {
    const [event] = replay([accessLine('/en/search?q=..%2F..%2F..%2Fdocs', '200', '5000')]);
    expect(event?.rawEvidence['kind']).toBe('attack-signature');
  });

  it('does not call a hostile referer a served file read', () => {
    const [event] = replay([
      '192.0.2.7 - - [10/Dec/2026:02:26:37 +0000] "GET /en HTTP/1.1" 200 900 "http://x/etc/passwd" "Mozilla/5.0"',
    ]);
    expect(event?.rawEvidence['kind']).toBe('attack-signature');
  });

  it('marks an injection that broke the server', () => {
    const [event] = replay([accessLine("/api/v1/x?id=1' OR '1'='1", '500')]);
    expect(event?.rawEvidence['outcome']).toBe('server-error');
    expect(event && classifyEventSeverity(event)).toBe('medium');
  });

  it('never stores a token that came in the query', () => {
    const [event] = replay([accessLine('/@fs/etc/passwd?token=abc123secretvalue', '404')]);
    expect(JSON.stringify(event)).not.toContain('abc123secretvalue');
  });

  it('caps a very long request before storing it', () => {
    const [event] = replay([accessLine(`/@fs/etc/passwd${'a'.repeat(20_000)}`, '404')]);
    expect(JSON.stringify(event).length).toBeLessThan(6_000);
  });

  it('says when the address had signed in earlier', () => {
    const events = replay([
      '192.0.2.7 - - [10/Dec/2026:02:20:00 +0000] "POST /api/v1/auth/login HTTP/1.1" 200 300 "-" "Mozilla/5.0"',
      accessLine('/@fs/etc/passwd', '404'),
    ]);
    const evidence = events.at(-1)?.rawEvidence['evidence'] as {
      priorSuccess: { signedInAt: string | null };
    };
    expect(evidence.priorSuccess.signedInAt).toBe('2026-12-10T02:20:00.000Z');
  });
});
