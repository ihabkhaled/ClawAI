import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as tar from 'tar';
import { extractArchive } from '../archive.utility';
import { LLAMA_RELEASE_ZIP_BASE64 } from './archive.fixtures';

// The release archives nest everything under one directory (`llama-b9095/…`); the tar
// extractor strips it, the zip extractor keeps the tree as it is.
describe('extractArchive', () => {
  let workDir = '';

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'llamacpp-archive-'));
  });

  afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  it('extracts a .tar.gz and strips its top directory', async () => {
    const sourceDir = path.join(workDir, 'source');
    fs.mkdirSync(path.join(sourceDir, 'llama-b9095', 'lib'), { recursive: true });
    fs.writeFileSync(path.join(sourceDir, 'llama-b9095', 'llama-server'), 'server');
    fs.writeFileSync(path.join(sourceDir, 'llama-b9095', 'lib', 'libggml.so'), 'lib');
    const archive = path.join(workDir, 'llama-b9095-bin-ubuntu-x64.tar.gz');
    await tar.create({ gzip: true, file: archive, cwd: sourceDir }, ['llama-b9095']);

    const binDir = path.join(workDir, 'bin');
    await extractArchive(archive, binDir);

    expect(fs.readFileSync(path.join(binDir, 'llama-server'), 'utf8')).toBe('server');
    expect(fs.readFileSync(path.join(binDir, 'lib', 'libggml.so'), 'utf8')).toBe('lib');
  });

  it('extracts a .zip and keeps its tree', async () => {
    const archive = path.join(workDir, 'llama-b1-bin-win-cpu-x64.zip');
    fs.writeFileSync(archive, Buffer.from(LLAMA_RELEASE_ZIP_BASE64, 'base64'));

    const binDir = path.join(workDir, 'bin');
    await extractArchive(archive, binDir);

    expect(fs.readFileSync(path.join(binDir, 'llama-b1', 'llama-server'), 'utf8')).toBe(
      '#!/bin/sh\n',
    );
    expect(fs.readFileSync(path.join(binDir, 'llama-b1', 'lib', 'libggml.so'), 'utf8')).toBe('x');
  });

  it('refuses an archive type it does not know', async () => {
    await expect(
      extractArchive(path.join(workDir, 'llama.rar'), path.join(workDir, 'bin')),
    ).rejects.toThrow('Unsupported archive');
  });

  // Vitest defines `require` for the modules it loads, the built ES module does not, so a
  // `require('tar')` passed every spec and failed on the dev stack ("require is not defined").
  it('does not call require, which an ES module does not have', () => {
    const source = fs.readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'archive.utility.ts'),
      'utf8',
    );
    expect(source).not.toContain('require(');
  });
});
