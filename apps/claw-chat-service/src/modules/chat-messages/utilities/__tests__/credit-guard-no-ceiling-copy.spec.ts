import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * ADR-296: auth-service owns the free-turn ceiling (`auth.freeTurnCeilingMicroUsd`) and sends it in
 * `paygWallet.turnCeilingMicroUsd`. Chat keeps no copy, so the old literal and the old constant must
 * never come back into the guard's code.
 */
const MODULE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const GUARD_CODE_DIRECTORIES = ['constants', 'managers', 'types', 'utilities'];
const GUARD_FILE = /^credit-(guard|fallback)[\w.-]*\.ts$/;
const FORBIDDEN_LITERAL = /\b150[_,]?000\b/;
const FORBIDDEN_NAME = /CREDIT_GUARD_ALLOWANCE_COVERS_TURN_MICRO_USD/;

function guardSources(): Array<{ file: string; text: string }> {
  return GUARD_CODE_DIRECTORIES.flatMap((directory) =>
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed in-repo source tree
    readdirSync(join(MODULE_DIR, directory))
      .filter((name) => GUARD_FILE.test(name))
      .map((name) => ({
        file: `${directory}/${name}`,
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed in-repo source file
        text: readFileSync(join(MODULE_DIR, directory, name), 'utf8'),
      })),
  );
}

describe('the credit guard holds no copy of the free-turn ceiling (ADR-296)', () => {
  const sources = guardSources();

  it('finds the guard code it is meant to watch', () => {
    const files = sources.map((source) => source.file);
    expect(files).toContain('utilities/credit-guard.utility.ts');
    expect(files).toContain('constants/credit-guard.constants.ts');
    expect(files).toContain('types/credit-fallback.types.ts');
  });

  it.each(sources.map((source) => [source.file, source.text] as const))(
    '%s has no 150000 literal and no old constant name',
    (_file, text) => {
      expect(text).not.toMatch(FORBIDDEN_LITERAL);
      expect(text).not.toMatch(FORBIDDEN_NAME);
    },
  );
});
