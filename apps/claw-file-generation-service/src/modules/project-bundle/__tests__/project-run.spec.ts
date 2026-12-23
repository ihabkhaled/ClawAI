/* eslint-disable security/detect-non-literal-fs-filename -- files in a temporary folder */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { ProjectReason } from '../enums/project.enum';
import { runProjectBuild } from '../utilities/project-run.utility';
import { limits, request, SITE } from './project-fixtures';

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'claw-project-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function workerScript(name: string, source: string): Promise<URL> {
  const path = join(dir, name);
  await writeFile(path, source);
  return pathToFileURL(path);
}

describe('worker isolation', () => {
  it('stops a worker that never answers', async () => {
    const url = await workerScript('spin.mjs', 'for (;;) {}');
    const result = await runProjectBuild(
      request(SITE, { limits: { ...limits, verifyTimeoutMs: 1000 } }),
      undefined,
      url,
    );

    expect(result).toMatchObject({ ok: false, reason: ProjectReason.TIMEOUT });
  });

  it('reports a crash and an abort, never a file', async () => {
    const url = await workerScript('crash.mjs', 'throw new Error("boom");');
    const crashed = await runProjectBuild(request(SITE), undefined, url);
    const aborted = await runProjectBuild(request(SITE), AbortSignal.abort(), url);

    expect(crashed).toMatchObject({ ok: false, reason: ProjectReason.CRASHED });
    expect(aborted).toMatchObject({ ok: false, reason: ProjectReason.TIMEOUT });
  });
});
