/* eslint-disable security/detect-non-literal-fs-filename -- reads this service's own fixed in-repo source tree */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * TD-047 / ADR-245: where this service sends an HTTP request. Every provider adapter, the model
 * visibility lookup and the credit-headroom read call a base URL an administrator typed into a
 * connector, so they all go through `http.utility.ts`, which pins every host no `*_URL` variable
 * names. A new raw client anywhere else fails here.
 */
const SRC = join(__dirname, '..', '..', '..');

const RAW_FETCH_ALLOWED: ReadonlyMap<string, string> = new Map([
  ['common/utilities/http.utility.ts', 'the one client: `send` pins every host no *_URL names'],
]);

// A method named \`fetch\` or a type-only import is not a client; a call or an import of one is.
const RAW_CLIENT =
  /(?<![\w.]|async )fetch\(|from 'axios'|from 'undici'|from 'node-fetch'|^import(?! type)[^\n]*'node:https?'|\bgot\(/mu;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      return name === '__tests__' || name === 'generated' ? [] : sourceFiles(path);
    }
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') && !path.endsWith('.d.ts')
      ? [path]
      : [];
  });
}

describe('connector-service outbound HTTP call sites (TD-047)', () => {
  it('has no raw HTTP client outside the pinned one', () => {
    const offenders = sourceFiles(SRC)
      .filter((file) => RAW_CLIENT.test(readFileSync(file, 'utf8')))
      .map((file) => relative(SRC, file).split(sep).join('/'))
      .filter((file) => !RAW_FETCH_ALLOWED.has(file));

    expect(offenders).toEqual([]);
  });

  it('routes every method of the client through `send`', () => {
    const source = readFileSync(join(SRC, 'common/utilities/http.utility.ts'), 'utf8');

    expect(source.match(/return send\(safeUrl,/gu)).toHaveLength(3);
    expect(source.match(/(?<![\w.]|async )fetch\(/gu)).toHaveLength(1);
  });
});
