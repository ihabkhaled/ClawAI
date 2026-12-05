import type { CommandResult, CommandRunner } from './types';

export interface JailStatus {
  jail: string;
  currentlyFailed: number;
  totalFailed: number;
  currentlyBanned: number;
  totalBanned: number;
  bannedIPs: string[];
}

/**
 * Jails configured for this project (`infra/fail2ban/jail.d/*.local`,
 * docs/11-runbooks/runbook-production-host-hardening.md section 3): `sshd`,
 * `claw-nginx-scan`, `claw-nginx-flood`, `claw-nginx-auth`, `claw-nginx-fakebot`,
 * `claw-nginx-crawler-abuse`, `recidive`. Not used to filter parsing — `fail2ban-client
 * status` is the source of truth for which jails exist — kept here only as a reference
 * for anyone reading a ban-spike event and wondering which jails to expect.
 */
export const KNOWN_JAILS = [
  'sshd',
  'claw-nginx-scan',
  'claw-nginx-flood',
  'claw-nginx-auth',
  'claw-nginx-fakebot',
  'claw-nginx-crawler-abuse',
  'recidive',
] as const;

/** Reads the `` `- Jail list:\tfoo, bar`` line out of `fail2ban-client status`. */
export function parseJailList(statusOutput: string): string[] {
  const line = statusOutput.split('\n').find((l) => l.includes('Jail list:'));
  if (!line) {
    return [];
  }
  const afterLabel = line.split('Jail list:')[1] ?? '';
  return afterLabel
    .split(',')
    .map((jail) => jail.trim())
    .filter(Boolean);
}

/** Parses `fail2ban-client status <jail>` output for one jail. */
export function parseJailStatus(jail: string, statusOutput: string): JailStatus {
  const readNumber = (label: string): number => {
    const line = statusOutput.split('\n').find((l) => l.includes(label));
    if (!line) {
      return 0;
    }
    const value = (line.split(label)[1] ?? '').trim();
    const parsed = Number.parseInt(value, 10);
    return Number.isNaN(parsed) ? 0 : parsed;
  };

  const bannedLine = statusOutput.split('\n').find((l) => l.includes('Banned IP list:'));
  const bannedIPs = bannedLine
    ? (bannedLine.split('Banned IP list:')[1] ?? '').trim().split(/\s+/).filter(Boolean)
    : [];

  return {
    jail,
    currentlyFailed: readNumber('Currently failed:'),
    totalFailed: readNumber('Total failed:'),
    currentlyBanned: readNumber('Currently banned:'),
    totalBanned: readNumber('Total banned:'),
    bannedIPs,
  };
}

export async function runFail2banStatus(run: CommandRunner): Promise<CommandResult> {
  return run('fail2ban-client', ['status']);
}

export async function runFail2banJailStatus(
  run: CommandRunner,
  jail: string,
): Promise<CommandResult> {
  return run('fail2ban-client', ['status', jail]);
}

/** Fetches the jail list, then every jail's status, all through the injected runner. */
export async function getAllJailStatuses(run: CommandRunner): Promise<JailStatus[]> {
  const overall = await runFail2banStatus(run);
  if (overall.exitCode !== 0) {
    return [];
  }
  const jails = parseJailList(overall.stdout);
  const statuses: JailStatus[] = [];
  for (const jail of jails) {
    const result = await runFail2banJailStatus(run, jail);
    if (result.exitCode === 0) {
      statuses.push(parseJailStatus(jail, result.stdout));
    }
  }
  return statuses;
}
