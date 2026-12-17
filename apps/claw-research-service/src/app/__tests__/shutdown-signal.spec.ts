/* eslint-disable security/detect-non-literal-fs-filename -- temp files created by the spec itself, and this service's own source files */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

/**
 * A deploy sends SIGTERM. The job worker gives its jobs back in `onModuleDestroy`, and Nest calls that
 * only when `enableShutdownHooks` was switched on. This sends a real signal to a real Nest process
 * (the same two lines both bootstraps use) and looks for what the hook wrote. Windows has no SIGTERM
 * delivery (the process is just ended), so the signal cases run where the containers do.
 */
const CHILD = `
require('reflect-metadata');
const { Module, Injectable } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const fs = require('node:fs');
class Holder { onModuleDestroy() { fs.writeFileSync(process.env.MARK, 'released'); } }
Injectable()(Holder);
class Root {}
Module({ providers: [Holder] })(Root);
NestFactory.createApplicationContext(Root, { logger: false }).then((app) => {
  if (process.env.HOOKS === '1') app.enableShutdownHooks(['SIGTERM', 'SIGINT']);
  setInterval(() => {}, 1000);
  fs.writeFileSync(process.env.READY, 'ready');
});
`;

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

async function signalChild(hooks: boolean): Promise<{ released: boolean; code: number | null }> {
  const directory = mkdtempSync(join(tmpdir(), 'research-shutdown-'));
  directories.push(directory);
  const mark = join(directory, 'mark');
  const ready = join(directory, 'ready');
  const child = spawn(process.execPath, ['-e', CHILD], {
    cwd: process.cwd(),
    env: { ...process.env, MARK: mark, READY: ready, HOOKS: hooks ? '1' : '0' },
    stdio: 'ignore',
  });
  const exited = new Promise<number | null>((resolve) =>
    child.once('exit', (code) => resolve(code)),
  );
  for (let waited = 0; !existsSync(ready) && waited < 25_000; waited += 50) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  expect(existsSync(ready)).toBe(true);
  child.kill('SIGTERM');
  const code = await exited;
  return { released: existsSync(mark) && readFileSync(mark, 'utf8') === 'released', code };
}

describe('a deploy signal', () => {
  it.skipIf(process.platform === 'win32')(
    'reaches onModuleDestroy when shutdown hooks are on',
    async () => {
      const result = await signalChild(true);
      expect(result.released).toBe(true);
    },
    45_000,
  );

  it.skipIf(process.platform === 'win32')(
    'is lost without shutdown hooks (the defect this slice closes)',
    async () => {
      const result = await signalChild(false);
      expect(result.released).toBe(false);
    },
    45_000,
  );

  it.each(['research-api.bootstrap.ts', 'research-worker.bootstrap.ts'])(
    'is turned on by %s for SIGTERM and SIGINT',
    (file) => {
      const source = readFileSync(join(__dirname, '..', file), 'utf8');
      expect(source).toMatch(/enableShutdownHooks\(\['SIGTERM', 'SIGINT'\]\)/);
    },
  );
});
