import { describe, expect, it } from 'vitest';
import { parseOsAuthLine } from '../auth-log.parser';

const REFERENCE_NOW = new Date('2026-12-05T00:00:00Z');

describe('parseOsAuthLine', () => {
  it('parses an sshd failed-password line', () => {
    const parsed = parseOsAuthLine(
      'Dec  5 13:45:01 prod-host sshd[1234]: Failed password for root from 198.51.100.9 port 51515 ssh2',
      REFERENCE_NOW,
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.program).toBe('sshd');
    expect(parsed?.event).toBe('auth-failure');
    expect(parsed?.user).toBe('root');
    expect(parsed?.sourceIp).toBe('198.51.100.9');
    expect(parsed?.time?.toISOString()).toBe('2026-12-05T13:45:01.000Z');
  });

  it('parses an sshd failed-password line for an invalid user', () => {
    const parsed = parseOsAuthLine(
      'Dec  5 13:45:01 prod-host sshd[1234]: Failed password for invalid user admin from 198.51.100.9 port 51515 ssh2',
      REFERENCE_NOW,
    );
    expect(parsed?.event).toBe('auth-failure');
    expect(parsed?.user).toBe('admin');
  });

  it('parses an sshd accepted-password line', () => {
    const parsed = parseOsAuthLine(
      'Dec  5 13:45:05 prod-host sshd[1234]: Accepted password for deploy from 10.0.0.5 port 22 ssh2',
      REFERENCE_NOW,
    );
    expect(parsed?.event).toBe('auth-success');
    expect(parsed?.user).toBe('deploy');
    expect(parsed?.sourceIp).toBe('10.0.0.5');
  });

  it('parses a sudo command line', () => {
    const parsed = parseOsAuthLine(
      'Dec  5 13:46:00 prod-host sudo:    ihab : TTY=pts/0 ; PWD=/root ; USER=root ; COMMAND=/bin/ls',
      REFERENCE_NOW,
    );
    expect(parsed?.program).toBe('sudo');
    expect(parsed?.event).toBe('sudo-command');
    expect(parsed?.user).toBe('ihab');
  });

  it('returns null for a line that is not syslog-shaped', () => {
    expect(parseOsAuthLine('totally unrelated line', REFERENCE_NOW)).toBeNull();
  });
});
