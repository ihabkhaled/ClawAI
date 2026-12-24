import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { URL } from 'node:url';

const readConfig = async (path) => {
  const text = await readFile(new URL(`../../infra/nginx/${path}`, import.meta.url), 'utf8');
  return text.replaceAll('\r\n', '\n').replaceAll(/#.*$/gmu, '');
};

const incidentBlocks = (config) => [
  ...config.matchAll(/location\s+([^{]*\/api\/v1\/incidents[^{]*)\{([^}]*)\}/gu),
];

test('the incidents route reaches incident-service in both edge configs', async () => {
  const locations = await readConfig('locations.conf');
  const distributed = await readConfig('nginx.distributed.conf.template');

  assert.match(locations, /set \$incident_backend https:\/\/incident-service:4024;/u);
  assert.match(
    distributed,
    /map \$host \$origin_incident\s*\{ default "\$\{CLAW_INCIDENT_ORIGIN\}"; \}/u,
  );
  assert.match(distributed, /set \$backend https:\/\/\$origin_incident;/u);
  assert.match(await readConfig('.env.distributed.example'), /^CLAW_INCIDENT_ORIGIN=\S+$/mu);
});

test('both edges cap the body, the connections, the rate and the slow body of the intake', async () => {
  for (const file of ['locations.conf', 'nginx.distributed.conf.template']) {
    const blocks = incidentBlocks(await readConfig(file));
    assert.equal(blocks.length, 1, `${file}: one location, so no path escapes the limits`);
    assert.equal(blocks[0][1].trim(), '/api/v1/incidents', file);
    for (const directive of [
      'client_max_body_size 256k;',
      'client_body_timeout 10s;',
      'limit_conn incident_conn 10;',
      'limit_conn per_ip_conn 100;',
      'limit_req zone=incident_ingest burst=30 nodelay;',
      'limit_req zone=claw_general burst=400 nodelay;',
      'limit_req zone=claw_crawler burst=150 nodelay;',
    ]) {
      assert.ok(blocks[0][2].includes(directive), `${file}: ${directive}`);
    }
  }
});

test('both edges define the incident zones by address, with no exemption', async () => {
  for (const file of ['nginx.conf', 'nginx.distributed.conf.template']) {
    const config = await readConfig(file);
    assert.match(
      config,
      /limit_req_zone \$binary_remote_addr zone=incident_ingest:10m rate=60r\/m;/u,
      file,
    );
    assert.match(config, /limit_conn_zone \$binary_remote_addr zone=incident_conn:10m;/u, file);
  }
});

test('no internal route of incident-service is opened at either edge', async () => {
  for (const file of ['locations.conf', 'nginx.distributed.conf.template']) {
    const config = await readConfig(file);
    assert.match(config, /location\s+\/api\/v1\/internal\/\s*\{\s*return 404;/u, file);
    assert.doesNotMatch(config, /location\s+[^{]*\/internal\/incident/u, file);
  }
});
