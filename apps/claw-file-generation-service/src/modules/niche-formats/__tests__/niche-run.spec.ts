/* eslint-disable security/detect-non-literal-fs-filename -- files in a temporary folder */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { FileErrorCode, FileFormat } from '@claw/shared-types';

import { defaultNicheSettings } from './support-niche-settings';
import { runNicheBuild } from '../utilities/niche-run.utility';

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'claw-niche-run-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function run(source: string, signal?: AbortSignal) {
  const path = join(dir, `${String(source.length)}.mjs`);
  await writeFile(path, source);
  return runNicheBuild(
    {
      input: FileFormat.JSON,
      output: FileFormat.ICS,
      bytes: Buffer.from('{}'),
      values: { ...defaultNicheSettings(), buildTimeoutMs: 1000 },
    },
    signal,
    pathToFileURL(path),
  );
}

describe('runNicheBuild', () => {
  it('stops a build that never ends', async () => {
    await expect(run('for (;;) {}')).resolves.toMatchObject({ errorCode: FileErrorCode.TIMEOUT });
  });

  it('reports a crash, and does not start once the job is stopped', async () => {
    await expect(run('throw new Error("boom");')).resolves.toMatchObject({
      errorCode: FileErrorCode.CONVERSION_FAILED,
    });
    await expect(run('throw new Error("no");', AbortSignal.abort())).resolves.toMatchObject({
      errorCode: FileErrorCode.TIMEOUT,
    });
  });
});
