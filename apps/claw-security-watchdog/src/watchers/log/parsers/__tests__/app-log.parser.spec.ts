import { describe, expect, it } from 'vitest';
import { parseAppLogLine } from '../app-log.parser';

describe('parseAppLogLine', () => {
  it('parses a pino JSON line with a numeric level', () => {
    const line = JSON.stringify({
      level: 50,
      time: 1_765_000_000_000,
      msg: 'boom',
      context: 'ChatController',
    });
    const parsed = parseAppLogLine(line);
    expect(parsed).not.toBeNull();
    expect(parsed?.level).toBe('error');
    expect(parsed?.msg).toBe('boom');
    expect(parsed?.context).toBe('ChatController');
    expect(parsed?.time?.getTime()).toBe(1_765_000_000_000);
  });

  it('parses a pino JSON line with a string level', () => {
    const parsed = parseAppLogLine(
      JSON.stringify({ level: 'info', time: 1_765_000_000_000, msg: 'ok' }),
    );
    expect(parsed?.level).toBe('info');
  });

  it('returns null for a non-JSON line', () => {
    expect(parseAppLogLine('plain text log line')).toBeNull();
  });

  it('returns null for malformed JSON', () => {
    expect(parseAppLogLine('{ not: valid json')).toBeNull();
  });
});
