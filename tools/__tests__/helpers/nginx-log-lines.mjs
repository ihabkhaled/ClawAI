import assert from 'node:assert/strict';

import { readRepoText } from './fail2ban-filters.mjs';

// Builds access-log lines from the REAL log_format directives, so a test line cannot drift from what nginx writes.

/** The format string of one `log_format` directive, its quoted parts joined. */
export function logFormat(file, name) {
  const body = new RegExp(String.raw`log_format ${name} ([\s\S]*?)';\n`, 'u').exec(
    readRepoText(file),
  );
  assert.ok(body, `log_format ${name} is missing in ${file}`);
  return [...`${body[1]}'`.matchAll(/'([^']*)'/gu)].map((match) => match[1]).join('');
}

/** What nginx would write for these variable values; a variable not given is written as `-`. */
export const renderLogLine = (format, values) =>
  format.replaceAll(/\$([a-z_0-9]+)/gu, (_, variable) => values[variable] ?? '-');

/** The same line as nginx wrote it before format v2: without the `rid=` ... `limit=` fields. */
export const withoutV2Fields = (line) =>
  line.replace(
    / rid=\S* rt=\S* ust="[^"]*" uaddr="[^"]*" host="[^"]*" rlen=\S* probe=\S* limit=\S*/u,
    '',
  );

/** An old-format claw_edge line turned into the v2 line for the same request. */
export const withV2Fields = (line, upstream = '-') =>
  line.replace(
    / crawler=(\S*) verdict=(\S*)$/u,
    ` rid=0123456789abcdef0123456789abcdef rt=0.004 ust="${upstream}" uaddr="${upstream === '-' ? '-' : '172.18.0.9:4001'}" ` +
      'host="claw.local" rlen=429 probe=0 limit=PASSED crawler=$1 verdict=$2',
  );
