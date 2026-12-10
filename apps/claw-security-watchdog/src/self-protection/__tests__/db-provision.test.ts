import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string =>
  // Both paths are literals below.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  readFileSync(new URL(path, import.meta.url), 'utf8');

const script = read('../../../../../infra/watchdog-db-provision/provision.sh');
const redisReader = read('../../watchers/db-redis-mongo/redis-live-data-source.ts');

describe('the database provisioning script', () => {
  it.each([
    ['a password in a `docker exec -e NAME=value`', /-e\s+\w+="\$\w*PASSWORD/u],
    ['a password flag to mongosh', /mongosh[^\n]*\s(-p|--password)\s/u],
    ['the password as a grep argument', /grep[^\n|]*"\$PASSWORD"/u],
  ])('never puts %s on a command line', (_label, pattern) => {
    expect(script).not.toMatch(pattern);
  });

  // `ACL LOG` also permits `ACL LOG RESET` and `ACL LIST` shows password hashes; Redis cannot
  // narrow either one. So the grant is exactly what the reader sends, plus the login check.
  it('grants the Redis user the commands the watcher sends and nothing else', () => {
    const granted = /-@all ([+a-z| ]+)/u.exec(script)?.[1]?.trim().split(' ') ?? [];
    const sent = [...redisReader.matchAll(/command\(\[([^\]]+)/gu)].map((call) => {
      const words = [...(call[1] ?? '').matchAll(/'([A-Z]+)'/gu)].map((word) => word[1]);
      return `+${words.join('|').toLowerCase()}`;
    });

    expect([...granted].sort()).toEqual([...sent, '+ping'].sort());
  });
});
