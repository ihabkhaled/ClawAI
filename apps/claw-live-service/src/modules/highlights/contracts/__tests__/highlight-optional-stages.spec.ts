/* eslint-disable security/detect-non-literal-fs-filename -- reads this service's own source files */
// Continuing a failed job does not run an optional stage again (ADR-270 amendment). The list it
// uses lives in the contracts; this keeps it equal to what the stage handlers declare.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { HIGHLIGHT_OPTIONAL_STAGES } from '../constants/highlight-stage.constants';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function sources(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sources(path);
    return name.endsWith('-stage.service.ts') ? [path] : [];
  });
}

describe('HIGHLIGHT_OPTIONAL_STAGES', () => {
  it('names exactly the stages whose handler says optional = true', () => {
    const optional: string[] = [];
    let handlers = 0;
    for (const path of sources(ROOT)) {
      const text = readFileSync(path, 'utf8');
      const stage = /readonly stage = HighlightStage\.(\w+);/.exec(text)?.[1];
      const flag = /readonly optional = (true|false);/.exec(text)?.[1];
      if (stage === undefined || flag === undefined) continue;
      handlers += 1;
      if (flag === 'true') optional.push(stage);
    }
    expect(handlers).toBe(11);
    expect([...HIGHLIGHT_OPTIONAL_STAGES.map(String)].sort()).toEqual(optional.sort());
  });
});
