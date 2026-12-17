/* oxlint-disable security/detect-non-literal-fs-filename -- the test reads two fixed source files of auth-service, never user input */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  DEEP_ALLOWANCE_ADMIT_PATH,
  DEEP_ALLOWANCE_SETTLE_PATH,
  DEEP_ALLOWANCE_SNAPSHOT_PATH,
} from '../constants/deep-admission.constants';

// Test-only override: point at another checkout of auth-service while its change is not merged here yet.
const authRoot =
  process.env['DEEP_AUTH_SERVICE_SRC'] ??
  resolve(__dirname, '../../../../../claw-auth-service/src');
const controllerFile = resolve(
  authRoot,
  'modules/deep-research-allowance/controllers/deep-research-internal.controller.ts',
);
const mainFile = resolve(authRoot, 'main.ts');

function first(source: string, pattern: RegExp): string {
  const found = pattern.exec(source)?.[1];
  if (found === undefined) {
    throw new Error(`no match for ${String(pattern)}`);
  }
  return found;
}

describe.skipIf(!existsSync(controllerFile))(
  'the auth-service routes the research side calls are the ones auth-service really serves',
  () => {
    it('matches the real controller path metadata plus the real global prefix', () => {
      const controller = readFileSync(controllerFile, 'utf8');
      const prefix = first(readFileSync(mainFile, 'utf8'), /setGlobalPrefix\('([^']+)'\)/u);
      const base = `/${prefix}/${first(controller, /@Controller\('([^']+)'\)/u)}`;

      expect(DEEP_ALLOWANCE_ADMIT_PATH).toBe(`${base}/${first(controller, /@Post\('(admit)'\)/u)}`);
      expect(DEEP_ALLOWANCE_SETTLE_PATH).toBe(
        `${base}/${first(controller, /@Post\('(settle)'\)/u)}`,
      );
      expect(`${DEEP_ALLOWANCE_SNAPSHOT_PATH}/:userId`).toBe(
        `${base}/${first(controller, /@Get\('(allowance\/:userId)'\)/u)}`,
      );
    });
  },
);
