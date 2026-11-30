import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

// The production frontend runs as the unprivileged `nextjs` user, and the standalone output is copied in as
// root. Without a cache directory that user owns, Next.js logs `EACCES ... mkdir .next/cache` as an unhandled
// rejection and caches nothing (seen in production 2026-11-30).
const dockerfile = readFileSync(repoPath('apps/claw-frontend/Dockerfile'), 'utf8').replaceAll(
  '\r\n',
  '\n',
);
const runner = dockerfile.slice(dockerfile.indexOf('AS runner'));

test('the runtime user owns the Next.js cache directory, and nothing else of the build output', () => {
  const beforeUser = runner.slice(0, runner.indexOf('\nUSER nextjs'));

  assert.match(beforeUser, /mkdir -p \.\/apps\/claw-frontend\/\.next\/cache/);
  assert.match(beforeUser, /chown nextjs:nextjs \.\/apps\/claw-frontend\/\.next\/cache/);
  assert.doesNotMatch(runner, /chown -R/);
  assert.doesNotMatch(runner, /--chown=/);
});
