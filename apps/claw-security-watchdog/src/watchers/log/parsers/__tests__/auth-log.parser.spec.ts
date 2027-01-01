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

  it('parses an ISO-timestamp (Ubuntu 24.04) sudo line and keeps only the first command token', () => {
    const parsed = parseOsAuthLine(
      '2026-12-05T13:46:00.123456+00:00 prod-host sudo[4242]:    deploy : TTY=pts/0 ; PWD=/srv ; USER=root ; COMMAND=/usr/bin/cat /etc/sudoers',
      REFERENCE_NOW,
    );
    expect(parsed?.event).toBe('sudo-command');
    expect(parsed?.time?.toISOString()).toBe('2026-12-05T13:46:00.123Z');
    expect(parsed?.command).toBe('/usr/bin/cat');
    expect(parsed?.touchesSudoers).toBe(true);
    expect(parsed?.runAs).toBe('root');
  });

  it('takes the first COMMAND= as the command and marks a repeated field ambiguous', () => {
    const forged = parseOsAuthLine(
      'Dec  5 13:46:00 prod-host sudo:    ihab : TTY=pts/0 ; PWD=/tmp ; USER=root ; COMMAND=/bin/vi /etc/sudoers ; COMMAND=/bin/ls',
      REFERENCE_NOW,
    );
    expect(forged?.command).toBe('/bin/vi');
    expect(forged?.touchesSudoers).toBe(true);
    expect(forged?.ambiguous).toBe(true);
    const plain = parseOsAuthLine(
      'Dec  5 13:46:00 prod-host sudo:    ihab : TTY=pts/0 ; PWD=/root ; USER=root ; COMMAND=/bin/ls',
      REFERENCE_NOW,
    );
    expect(plain?.ambiguous).toBe(false);
  });

  it('parses accepted logins of other methods and a su, a crontab and an account line', () => {
    expect(
      parseOsAuthLine(
        'Dec  5 13:45:05 h sshd[1]: Accepted keyboard-interactive/pam for deploy from 203.0.113.5 port 22 ssh2',
        REFERENCE_NOW,
      )?.event,
    ).toBe('auth-success');
    expect(
      parseOsAuthLine('Dec  5 13:45:05 h su[1]: Successful su for root by deploy', REFERENCE_NOW)
        ?.event,
    ).toBe('su-root');
    expect(
      parseOsAuthLine('Dec  5 13:45:05 h crontab[1]: (deploy) BEGIN EDIT (deploy)', REFERENCE_NOW)
        ?.event,
    ).toBe('cron-edit');
    const account = parseOsAuthLine(
      'Dec  5 13:45:05 h useradd[1]: new user: name=eve, UID=1002, GID=1002',
      REFERENCE_NOW,
    );
    expect(account?.accountAction).toBe('new-user');
    expect(account?.target).toBe('eve');
  });

  it.each([
    [
      'a December line read after New Year',
      'Dec 31 23:59:58',
      '2027-01-01T00:00:05Z',
      '2026-12-31',
    ],
    [
      'an old December line read in January',
      'Dec  5 13:45:01',
      '2027-01-20T00:00:00Z',
      '2026-12-05',
    ],
    ['a January line read in January', 'Jan  1 00:00:02', '2027-01-01T00:00:05Z', '2027-01-01'],
    [
      'a January line from a host ahead of UTC',
      'Jan  1 01:00:00',
      '2026-12-31T23:00:00Z',
      '2027-01-01',
    ],
    ['a line of today', 'Dec  5 13:45:01', '2026-12-05T13:45:02Z', '2026-12-05'],
  ])('dates %s in the right year, though syslog writes none', (_name, stamp, now, day) => {
    const parsed = parseOsAuthLine(
      `${stamp} prod-host sshd[1]: Accepted password for deploy from 10.0.0.5 port 22 ssh2`,
      new Date(now),
    );
    expect(parsed?.time?.toISOString().slice(0, 10)).toBe(day);
  });

  it('returns null for a line that is not syslog-shaped', () => {
    expect(parseOsAuthLine('totally unrelated line', REFERENCE_NOW)).toBeNull();
  });
});
