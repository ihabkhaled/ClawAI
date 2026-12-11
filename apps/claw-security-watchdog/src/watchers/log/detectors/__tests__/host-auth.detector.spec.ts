import { describe, expect, it } from 'vitest';
import { HostAuthDetector, type HostAuthConfig } from '../host-auth.detector';
import { parseOsAuthLine } from '../../parsers/auth-log.parser';

const NOW = new Date('2026-12-05T12:00:00Z');
const T0 = Date.UTC(2026, 11, 5, 13, 0, 0);

const config: HostAuthConfig = {
  authAllowedSshUsers: ['ihabkhaled', 'deploy'],
  authAllowedSudoUsers: ['ihabkhaled', 'deploy'],
  authDedupeWindowMs: 600_000,
  authSudoFailureThreshold: 3,
  authSudoFailureWindowMs: 300_000,
  authLearnWindowMs: 3_600_000,
  authMaxKnownSources: 100,
};

function line(program: string, message: string, ts = 'Dec  5 13:00:00'): string {
  return `${ts} prod-host ${program}: ${message}`;
}

function observe(
  detector: HostAuthDetector,
  text: string,
  atMs: number = T0,
): ReturnType<HostAuthDetector['observe']> {
  const parsed = parseOsAuthLine(text, NOW);
  if (!parsed) throw new Error(`line did not parse: ${text}`);
  return detector.observe(parsed, atMs);
}

function seeded(known: string[] = []): HostAuthDetector {
  const detector = new HostAuthDetector(config);
  detector.seed(new Set(known), T0);
  return detector;
}

describe('HostAuthDetector ssh logins', () => {
  it('flags a new source of an allowed user as suspicious and returns the key to persist', () => {
    const result = observe(
      seeded(),
      line('sshd[10]', 'Accepted publickey for ihabkhaled from 203.0.113.7 port 50022 ssh2'),
    );
    expect(result.finding?.kind).toBe('auth-ssh-new-source');
    expect(result.finding?.severity).toBe('suspicious');
    expect(result.finding?.source).toBe('203.0.113.7');
    expect(result.learnedKey).toBe('ihabkhaled@203.0.113.7');
  });

  it('stays quiet for a known source, and for a repeat of a source it just learned', () => {
    const detector = seeded(['deploy@198.51.100.4']);
    const text = line('sshd[10]', 'Accepted publickey for deploy from 198.51.100.4 port 1 ssh2');
    expect(observe(detector, text).finding).toBeNull();
    const fresh = line('sshd[11]', 'Accepted password for deploy from 203.0.113.9 port 2 ssh2');
    expect(observe(detector, fresh, T0 + 1).finding).not.toBeNull();
    expect(observe(detector, fresh, T0 + 700_000).finding).toBeNull();
  });

  it('learns silently during the first-run window, but not after it', () => {
    const detector = new HostAuthDetector(config);
    detector.seed(null, T0);
    const text = line('sshd[10]', 'Accepted publickey for deploy from 203.0.113.50 port 1 ssh2');
    const learned = observe(detector, text, T0 + 1_000);
    expect(learned.finding).toBeNull();
    expect(learned.learnedKey).toBe('deploy@203.0.113.50');
    const later = line('sshd[10]', 'Accepted publickey for deploy from 203.0.113.51 port 1 ssh2');
    expect(observe(detector, later, T0 + 3_700_000).finding?.kind).toBe('auth-ssh-new-source');
  });

  it('is a confirmed threat for root even from a known source and during learning', () => {
    const detector = new HostAuthDetector(config);
    detector.seed(null, T0);
    const result = observe(
      detector,
      line('sshd[10]', 'Accepted publickey for root from 203.0.113.7 port 50022 ssh2'),
    );
    expect(result.finding?.severity).toBe('confirmed-threat');
    expect(result.finding?.kind).toBe('auth-compromise-ssh-root');
  });

  it('is a confirmed threat for a user outside the allowed list', () => {
    const result = observe(
      seeded(),
      line('sshd[10]', 'Accepted password for backup from 198.51.100.77 port 22 ssh2'),
    );
    expect(result.finding?.severity).toBe('confirmed-threat');
    expect(result.finding?.kind).toBe('auth-compromise-ssh-user');
  });

  it('emits one event per (kind, user, source) per window', () => {
    const detector = seeded();
    const text = line('sshd[10]', 'Accepted password for root from 203.0.113.7 port 22 ssh2');
    expect(observe(detector, text, T0).finding).not.toBeNull();
    expect(observe(detector, text, T0 + 60_000).finding).toBeNull();
    expect(observe(detector, text, T0 + 700_000).finding).not.toBeNull();
  });
});

describe('HostAuthDetector forged lines and floods', () => {
  it('a forged line cannot silence a different command by the same user', () => {
    const detector = seeded();
    const forged = line(
      'sudo',
      '   ihabkhaled : TTY=pts/0 ; PWD=/ ; USER=root ; COMMAND=/usr/bin/bash',
    );
    const real = line(
      'sudo',
      '   ihabkhaled : TTY=pts/0 ; PWD=/ ; USER=root ; COMMAND=/usr/bin/zsh',
    );
    expect(observe(detector, forged).finding?.kind).toBe('auth-sudo-root-shell');
    expect(observe(detector, real, T0 + 1).finding?.kind).toBe('auth-sudo-root-shell');
  });

  it('a flood of new usernames does not reset the failure counter of a real one', () => {
    const detector = seeded();
    const fail = (user: string, at: number) =>
      observe(
        detector,
        line(
          'sudo',
          `   ${user} : 1 incorrect password attempt ; TTY=pts/0 ; PWD=/ ; USER=root ; COMMAND=/bin/ls`,
        ),
        at,
      );
    fail('victim', T0);
    fail('victim', T0 + 1);
    for (let i = 0; i < 1_500; i += 1) fail(`bot${i}`, T0 + 2 + i);
    expect(fail('victim', T0 + 2_000).finding?.kind).toBe('auth-sudo-failure-burst');
  });
});

describe('HostAuthDetector failure counter cap', () => {
  it('never evicts an account that is one failure short of the threshold', () => {
    const detector = seeded();
    const fail = (user: string, at: number) =>
      observe(
        detector,
        line(
          'sudo',
          `   ${user} : 1 incorrect password attempt ; TTY=pts/0 ; PWD=/ ; USER=root ; COMMAND=/bin/ls`,
        ),
        at,
      );
    fail('near', T0);
    fail('near', T0 + 1);
    for (let i = 0; i < 3_000; i += 1) fail(`one-off-${i}`, T0 + 2 + i);
    expect(fail('near', T0 + 5_000).finding?.kind).toBe('auth-sudo-failure-burst');
  });
});

describe('HostAuthDetector counter memory ceiling', () => {
  it('keeps the failure map bounded even when every account is protected', () => {
    const detector = seeded();
    for (let i = 0; i < 6_000; i += 1) {
      for (let n = 0; n < 2; n += 1) {
        observe(
          detector,
          line(
            'sudo',
            `   u${i} : 1 incorrect password attempt ; TTY=pts/0 ; PWD=/ ; USER=root ; COMMAND=/bin/ls`,
          ),
          T0 + i,
        );
      }
    }
    const size = (detector as unknown as { sudoFailures: Map<string, number[]> }).sudoFailures.size;
    expect(size).toBeLessThanOrEqual(5_000);
  });
});

describe('HostAuthDetector sudo and su', () => {
  it('does not raise an event for an ordinary sudo command by an allowed user, it only counts', () => {
    const detector = seeded();
    const result = observe(
      detector,
      line(
        'sudo',
        '   ihabkhaled : TTY=pts/0 ; PWD=/home/ihabkhaled ; USER=root ; COMMAND=/usr/bin/apt update',
      ),
    );
    expect(result.finding).toBeNull();
    expect(detector.counters.sudoCommands).toBe(1);
  });

  it('flags a root shell through sudo as suspicious, without the arguments', () => {
    const result = observe(
      seeded(),
      line('sudo', '   deploy : TTY=pts/1 ; PWD=/tmp ; USER=root ; COMMAND=/usr/bin/bash -i'),
    );
    expect(result.finding?.kind).toBe('auth-sudo-root-shell');
    expect(result.finding?.severity).toBe('suspicious');
    expect(JSON.stringify(result.finding?.evidence)).not.toContain('-i');
  });

  it('flags a line that repeats COMMAND= or USER= as possible forged log text, not as fine', () => {
    const forgedArgs = observe(
      seeded(),
      line(
        'sudo',
        '   ihabkhaled : TTY=pts/0 ; PWD=/tmp ; USER=root ; COMMAND=/bin/echo hi ; COMMAND=/bin/ls',
      ),
    );
    expect(forgedArgs.finding?.kind).toBe('auth-sudo-ambiguous-line');
    const forgedPwd = observe(
      seeded(),
      line(
        'sudo',
        '   ihabkhaled : TTY=pts/0 ; PWD=/x ; USER=bob ; COMMAND=/bin/true ; USER=root ; COMMAND=/bin/ls',
      ),
    );
    expect(forgedPwd.finding?.kind).toBe('auth-sudo-ambiguous-line');
  });

  it('does not let a forged USER= hide a root shell: ambiguity widens the check', () => {
    const result = observe(
      seeded(),
      line(
        'sudo',
        '   deploy : TTY=pts/1 ; PWD=/x ; USER=bob ; COMMAND=/bin/true ; USER=root ; COMMAND=/usr/bin/bash',
      ),
    );
    expect(result.finding?.kind).toBe('auth-sudo-root-shell');
    expect(result.finding?.evidence).toMatchObject({ ambiguous: true });
  });

  it('still catches /etc/sudoers when forged text hides it behind a second COMMAND=', () => {
    const result = observe(
      seeded(),
      line(
        'sudo',
        '   deploy : TTY=pts/1 ; PWD=/tmp ; USER=root ; COMMAND=/usr/bin/vi /etc/sudoers ; COMMAND=/bin/ls',
      ),
    );
    expect(result.finding?.kind).toBe('auth-sudoers-edit');
  });

  it('flags a sudoers edit as a confirmed threat, by tool or by path', () => {
    const viaTool = observe(
      seeded(),
      line('sudo', '   deploy : TTY=pts/1 ; PWD=/tmp ; USER=root ; COMMAND=/usr/sbin/visudo'),
    );
    expect(viaTool.finding?.kind).toBe('auth-sudoers-edit');
    expect(viaTool.finding?.severity).toBe('confirmed-threat');
    const viaPath = observe(
      seeded(),
      line(
        'sudo',
        '   deploy : TTY=pts/1 ; PWD=/tmp ; USER=root ; COMMAND=/usr/bin/tee /etc/sudoers.d/90-x',
      ),
    );
    expect(viaPath.finding?.kind).toBe('auth-sudoers-edit');
    expect(JSON.stringify(viaPath.finding)).not.toContain('90-x');
  });

  it.each([
    '/usr/bin/cat /etc/sudoers.d/nydus',
    '/bin/ls -la /etc/sudoers.d',
    '/usr/bin/grep -r NOPASSWD /etc/sudoers',
  ])('does not call reading sudoers an edit: %s', (command) => {
    const result = observe(
      seeded(),
      line('sudo', `   deploy : TTY=pts/1 ; PWD=/tmp ; USER=root ; COMMAND=${command}`),
    );
    expect(result.finding?.kind).not.toBe('auth-sudoers-edit');
  });

  it.each([
    '/tmp/cat /etc/sudoers',
    '/usr/local/bin/cat /etc/sudoers',
    '/usr/bin/cp /tmp/x /etc/sudoers.d/x',
    '/usr/bin/sed -i s/a/b/ /etc/sudoers',
    '/usr/bin/sh -c cat /tmp/x > /etc/sudoers',
  ])('still calls it an edit: %s', (command) => {
    const result = observe(
      seeded(),
      line('sudo', `   deploy : TTY=pts/1 ; PWD=/tmp ; USER=root ; COMMAND=${command}`),
    );
    expect(result.finding?.kind).toBe('auth-sudoers-edit');
  });

  it.each(['ENV=LD_PRELOAD=/tmp/e.so', 'CHROOT=/tmp/root'])(
    'does not trust a reader when sudo sets %s',
    (field) => {
      const result = observe(
        seeded(),
        line(
          'sudo',
          `   deploy : TTY=pts/1 ; PWD=/tmp ; USER=root ; ${field} ; COMMAND=/usr/bin/cat /etc/sudoers`,
        ),
      );
      expect(result.finding?.kind).toBe('auth-sudoers-edit');
    },
  );

  it('flags sudo by a user outside the allowed list', () => {
    const result = observe(
      seeded(),
      line('sudo', '   www-data : TTY=unknown ; PWD=/ ; USER=root ; COMMAND=/bin/ls'),
    );
    expect(result.finding?.kind).toBe('auth-sudo-unexpected-user');
  });

  it('trips on a burst of sudo failures but not on one', () => {
    const detector = seeded();
    const failure = line(
      'sudo',
      'pam_unix(sudo:auth): authentication failure; logname=deploy uid=1001 euid=0 tty=/dev/pts/0 ruser=deploy rhost=  user=deploy',
    );
    expect(observe(detector, failure, T0).finding).toBeNull();
    expect(observe(detector, failure, T0 + 1_000).finding).toBeNull();
    const third = observe(detector, failure, T0 + 2_000);
    expect(third.finding?.kind).toBe('auth-sudo-failure-burst');
    expect(third.finding?.severity).toBe('suspicious');
  });

  it('counts "N incorrect password attempts" and flags a user not in sudoers at once', () => {
    const attempts = observe(
      seeded(),
      line(
        'sudo',
        '   deploy : 3 incorrect password attempts ; TTY=pts/0 ; PWD=/ ; USER=root ; COMMAND=/bin/ls',
      ),
    );
    expect(attempts.finding?.kind).toBe('auth-sudo-failure-burst');
    const notListed = observe(
      seeded(),
      line(
        'sudo',
        '   mallory : user NOT in sudoers ; TTY=pts/0 ; PWD=/ ; USER=root ; COMMAND=/bin/ls',
      ),
    );
    expect(notListed.finding?.kind).toBe('auth-sudo-failure-burst');
  });

  it('flags a root session opened by an unexpected invoker only', () => {
    const detector = seeded();
    const unexpected = observe(
      detector,
      line(
        'sudo',
        'pam_unix(sudo:session): session opened for user root(uid=0) by mallory(uid=1005)',
      ),
    );
    expect(unexpected.finding?.kind).toBe('auth-root-session-unexpected');
    const expected = observe(
      detector,
      line(
        'sudo',
        'pam_unix(sudo:session): session opened for user root(uid=0) by deploy(uid=1001)',
      ),
    );
    expect(expected.finding).toBeNull();
    const cron = observe(
      detector,
      line('CRON[55]', 'pam_unix(cron:session): session opened for user root(uid=0) by (uid=0)'),
    );
    expect(cron.finding).toBeNull();
  });

  it('flags su to root', () => {
    const result = observe(seeded(), line('su[88]', '(to root) deploy on pts/0'));
    expect(result.finding?.kind).toBe('auth-su-root');
  });
});

describe('HostAuthDetector accounts and cron', () => {
  it.each([
    [
      'useradd[5]',
      'new user: name=eve, UID=1002, GID=1002, home=/home/eve, shell=/bin/bash, from=/dev/pts/0',
      'auth-new-user',
    ],
    ['groupadd[5]', 'group added to /etc/group: name=ops, GID=1003', 'auth-new-group'],
    ['usermod[5]', "add 'eve' to group 'sudo'", 'auth-user-modified'],
    ['usermod[5]', "change user 'eve' password", 'auth-user-modified'],
    ['userdel[5]', "delete user 'eve'", 'auth-user-deleted'],
    ['passwd[5]', 'pam_unix(passwd:chauthtok): password changed for eve', 'auth-password-changed'],
    ['chsh[5]', "changed user 'eve' shell to '/bin/zsh'", 'auth-shell-changed'],
  ])('flags %s %s', (program, message, kind) => {
    const result = observe(seeded(), line(program, message));
    expect(result.finding?.kind).toBe(kind);
    expect(result.finding?.severity).toBe('suspicious');
    expect(JSON.stringify(result.finding?.evidence)).toMatch(/eve|ops/);
  });

  it('flags a crontab replace and dedupes the repeat', () => {
    const detector = seeded();
    const text = line('crontab[91]', '(deploy) REPLACE (deploy)');
    expect(observe(detector, text).finding?.kind).toBe('auth-cron-edit');
    expect(observe(detector, text, T0 + 1_000).finding).toBeNull();
  });

  it('defangs control characters in evidence', () => {
    const result = observe(seeded(), line('useradd[5]', 'new user: name=e\u001b[31mve, UID=1'));
    expect(JSON.stringify(result.finding)).not.toContain('\u001b');
  });
});
