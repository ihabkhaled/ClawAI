import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// The file studio mails a file to its owner through workspace-service with the platform's existing SMTP variables, and
// file-generation calls auth-service (the daily file allowance) and chat-service (translations). Both read the root
// .env, so what is held here is that the values really arrive, and that a missing mail setup can stop nothing.

const read = (path) => readFileSync(repoPath(path), 'utf8');
const COMPOSE_FILES = [
  'docker/docker-compose.dev.services.yml',
  'docker/docker-compose.prod.services.yml',
];
const TEMPLATES = ['.env.example', 'scripts/install.sh', 'scripts/install.ps1'];
const MAIL_CONFIG =
  'apps/claw-workspace-service/src/modules/delivery/utilities/delivery-mail-config.utility.ts';

const MAIL_VARIABLES = [
  ...new Set([...read(MAIL_CONFIG).matchAll(/^ {2}(CONTACT_[A-Z_]+):/gmu)].map((m) => m[1])),
];

const template = (path) =>
  new Map([...read(path).matchAll(/^([A-Z][A-Z0-9_]*)=(.*?)\r?$/gmu)].map((m) => [m[1], m[2]]));

test('workspace-service mails with the variables auth-service mails with', () => {
  assert.ok(MAIL_VARIABLES.length >= 8, 'the delivery mail schema was read');
  const auth = read('apps/claw-auth-service/src/app/config/app.config.ts');
  for (const name of MAIL_VARIABLES) assert.match(auth, new RegExp(`\\b${name}:`, 'u'));
});

for (const path of COMPOSE_FILES) {
  const { services, networks } = parse(read(path), { merge: true });

  test(`${path}: workspace-service gets the mail settings and can reach a mail server`, () => {
    const workspace = services['workspace-service'];
    assert.equal(workspace.env_file, '../.env', 'the whole .env, mail settings included');
    for (const name of MAIL_VARIABLES) {
      assert.equal(
        workspace.environment?.[name],
        undefined,
        `${name} is set in one place, .env; a second one here would shadow it`,
      );
    }
    assert.ok(
      workspace.networks.some((key) => networks[key].internal !== true),
      'every network of workspace-service is internal, so no mail could leave',
    );
  });

  test(`${path}: file-generation-service calls auth and chat over https whatever the .env says`, () => {
    const { environment } = services['file-generation-service'];
    assert.equal(environment.AUTH_SERVICE_URL, 'https://auth-service:4001');
    assert.equal(environment.CHAT_SERVICE_URL, 'https://chat-service:4002');
  });
}

for (const path of TEMPLATES) {
  test(`${path} names every mail setting, switched off`, () => {
    const values = template(path);
    for (const name of MAIL_VARIABLES) assert.ok(values.has(name), `${name} is missing`);
    assert.equal(values.get('CONTACT_EMAIL_ENABLED'), 'false');
    assert.equal(values.get('CONTACT_SMTP_PASS'), '', 'no credential in a template');
  });
}

test('a production .env without mail settings blocks no deployment', () => {
  assert.doesNotMatch(read('scripts/prod-required-env.manifest'), /^[^#\n]*\|CONTACT_/mu);
  const config = read('apps/claw-workspace-service/src/app/config/app.config.ts');
  assert.doesNotMatch(config, /CONTACT_/u, 'the boot check must not know them: absent means off');
});
