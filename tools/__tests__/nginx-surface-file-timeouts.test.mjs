import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { URL } from 'node:url';

// Compare, Consensus, Escalation and the labs look whether a send asks for a file before they run their
// models: routing reads it, then a locked archive may be opened. The file itself is made after the answer.
// An edge that cuts the request during the look shows a 504 for a send that was fine.

const SURFACES = [
  'parallel',
  'consensus',
  'escalation-chain',
  'decompose',
  'best-of-n',
  'verify',
  'pipeline',
  'cost-ensemble',
  'role-pack',
];

const read = (path) => readFile(new URL(`../../${path}`, import.meta.url), 'utf8');
const ms = (source, pattern, what) => {
  const found = pattern.exec(source);
  assert.ok(found, `${what} moved: read it from its new place`);
  return Number(found[1].replaceAll('_', ''));
};

test('the edge outlasts the look whether a send asks for a file, on every surface', async () => {
  const chat = 'apps/claw-chat-service/src/modules';
  const settings = await read(`${chat}/tunable-settings/settings/chat.settings.ts`);
  const constants = await read(`${chat}/file-turn/constants/file-turn.constants.ts`);
  const reading = ms(
    settings,
    /'chat\.surfaceFileReadWaitMs',[^}]*?\bmax: ([\d_]+),/u,
    'the reading wait',
  );
  const look = ms(constants, /FILE_WORK_LOOK_MAX_MS = ([\d_]+);/u, 'the look limit');

  for (const path of ['locations.conf', 'nginx.distributed.conf.template']) {
    const config = await read(`infra/nginx/${path}`);
    for (const surface of SURFACES) {
      const block = new RegExp(
        `location /api/v1/chat-messages/${surface} \\{[^}]*proxy_read_timeout (\\d+)s;`,
        'u',
      ).exec(config);
      assert.ok(block, `${path} has no read timeout for ${surface}`);
      assert.ok(
        Number(block[1]) * 1000 > reading + look,
        `${path}: ${surface} is cut after ${block[1]} s, the look takes up to ${String((reading + look) / 1000)} s`,
      );
    }
  }
});
