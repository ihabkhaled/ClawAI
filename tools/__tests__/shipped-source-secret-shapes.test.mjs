// Shipped source holds no access-key-shaped literal, even a made-up one (rules/69 item 6).
//
// The compiled file goes into a production image, and Trivy's secret scanner
// reads it there. On 2026-11-30 a fake AWS key id in a classifier prompt in
// memory-service was a CRITICAL finding that failed the image scan. gitleaks
// had let the same line through, so only building and scanning the image showed
// it. A prompt that needs such an example builds it from parts at run time.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { GIT_MAX_BUFFER_BYTES } from '../lib/git.mjs';
import { repoPath } from '../lib/repo.mjs';

const SHAPES = [['AWS access key id', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/u]];
const SHIPPED =
  /^(?:apps\/claw-[a-z-]+|packages\/shared-[a-z-]+)\/(?:src|prisma)\/.+\.(?:ts|tsx|js|cjs|mjs)$/u;
const NOT_SHIPPED = /(?:__tests__|\.spec\.|\.test\.|\/generated\/)/u;

const files = execFileSync('git', ['ls-files', 'apps', 'packages'], {
  cwd: repoPath(),
  encoding: 'utf8',
  maxBuffer: GIT_MAX_BUFFER_BYTES,
})
  .split('\n')
  .filter((file) => SHIPPED.test(file) && !NOT_SHIPPED.test(file));

test('no shipped source file holds an access-key-shaped literal', () => {
  assert.ok(files.length > 1000, `expected the shipped sources, found ${files.length}`);
  const found = [];
  for (const file of files) {
    let source;
    try {
      source = readFileSync(repoPath(file), 'utf8');
    } catch {
      continue; // listed by git but deleted in the working tree
    }
    source.split('\n').forEach((line, index) => {
      for (const [label, pattern] of SHAPES) {
        // The match itself is never printed.
        if (pattern.test(line)) found.push(`${file}:${index + 1} ${label}`);
      }
    });
  }
  assert.deepEqual(found, [], found.join('\n'));
});
