import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const locations = readFileSync('infra/nginx/locations.conf', 'utf8');
const mainSource = readFileSync('apps/claw-incident-service/src/main.ts', 'utf8');

/** The text of one `location <prefix> { ... }` block, up to its closing brace at the same depth. */
function locationBlock(prefix) {
  const start = locations.indexOf(`location ${prefix} {`);
  assert.notEqual(start, -1, `no location ${prefix}`);
  let depth = 0;
  for (let index = locations.indexOf('{', start); index < locations.length; index += 1) {
    if (locations[index] === '{') depth += 1;
    if (locations[index] === '}') depth -= 1;
    if (depth === 0) return locations.slice(start, index + 1);
  }
  throw new Error('unbalanced location block');
}

test('the incident location cuts a slow body at the edge (threat F07, ADV-056)', () => {
  const block = locationBlock('/api/v1/incidents');
  const body = /client_body_timeout\s+(\d+)s;/u.exec(block);
  assert.ok(body, 'client_body_timeout is set in the location');
  assert.ok(Number(body[1]) <= 15, 'a body may take at most 15 seconds');
  assert.match(block, /client_max_body_size\s+256k;/u);
  assert.match(block, /proxy_read_timeout\s+\d+s;/u);
});

test('the service sets its own request deadline from a registry setting at start', () => {
  assert.match(mainSource, /applyBodyReadDeadline\(/u);
  assert.match(mainSource, /bodyReadTimeoutSeconds/u);
});
