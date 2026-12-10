import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isScannerProbe } from '../outcome/classify-outcome';
import { detectAttackSignatures } from '../watchers/log/detectors/attack-signature.detector';
import { parseNginxAccessLine } from '../watchers/log/parsers/nginx-access-log.parser';

interface Sample {
  path: string;
  edge: boolean;
  signature: boolean;
}

/** The list nginx and fail2ban are checked against too (tools/__tests__/watchdog-sample-paths.test.mjs). */
const { paths } = JSON.parse(
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed repo file.
  readFileSync(
    new URL('../../../../infra/security-samples/scanner-paths.json', import.meta.url),
    'utf8',
  ),
) as { paths: Sample[] };

function signatureFor(path: string): boolean {
  const line = parseNginxAccessLine(
    `192.0.2.9 - - [10/Dec/2026:02:00:00 +0000] "GET ${path} HTTP/1.1" 404 146 "-" "curl/8" crawler= verdict=none`,
  );
  if (line === null) throw new Error(`unparseable sample: ${path}`);
  return detectAttackSignatures(line) !== null;
}

describe('shared sample paths', () => {
  it.each(paths)('$path', ({ path, edge, signature }) => {
    expect(isScannerProbe(path)).toBe(edge);
    expect(signatureFor(path)).toBe(signature);
  });
});
