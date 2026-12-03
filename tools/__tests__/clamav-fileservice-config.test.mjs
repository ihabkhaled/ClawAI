import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// The scanner behind EVERY upload path of file-service: the `clamav` service of the databases compose files and the
// clamd.conf in infra/clamav-fileservice (ADR-262). file-service treats a reply that ends in "OK" as clean, and clamd
// says OK for bytes it did not scan: measured on the pinned image, a file inside an archive that is above MaxFileSize
// is skipped (a 150 MB member matching a test signature was not matched), and a top-level file above a limit is OK
// unless AlertExceedsMax is on. A floating image tag would also change that behaviour under us. Each rule below is a
// function that returns what is wrong, so the real files must return nothing and a spoiled copy must return something
// (the last tests). Runbook: docs/11-runbooks/runbook-clamav-unreachable.md.

const raw = (relative) => readFileSync(repoPath(relative), 'utf8');
const CONF_DIR = 'infra/clamav-fileservice';
const CONF = raw(`${CONF_DIR}/clamd.conf`);
const MOUNT = '../infra/clamav-fileservice:/etc/claw-clamd:ro';
const LIMIT = '2147483647';
const DIGEST_PINNED = /^clamav\/clamav-debian:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/u;

/** The value of one directive (the last one wins in clamd); undefined when it is not set. */
function directive(text, name) {
  const lines = text.split('\n').filter((line) => line.startsWith(`${name} `));
  return lines.at(-1)?.slice(name.length).trim();
}

/** What is wrong with a clamd.conf that fronts file-service. */
function confProblems(text) {
  const problems = [];
  if (text.includes('\r')) {
    problems.push('has a carriage return');
  }
  if (directive(text, 'AlertExceedsMax') !== 'yes') {
    problems.push('AlertExceedsMax is not yes: a file over a limit is answered OK, unscanned');
  }
  for (const name of ['StreamMaxLength', 'MaxFileSize', 'MaxScanSize']) {
    if (directive(text, name) !== LIMIT) {
      problems.push(`${name} is not ${LIMIT}`);
    }
  }
  const fileSize = Number(directive(text, 'MaxFileSize'));
  const scanSize = Number(directive(text, 'MaxScanSize'));
  if (!(fileSize >= scanSize)) {
    problems.push(
      'MaxFileSize is below MaxScanSize: an archive member over it is skipped, not reported',
    );
  }
  if (!(Number(directive(text, 'MaxScanTime')) >= 600_000)) {
    problems.push('MaxScanTime is below 600000 ms');
  }
  // What the image's own config sets, which file-service, the healthcheck and the watchdog rely on.
  if (directive(text, 'TCPSocket') !== '3310') {
    problems.push('TCPSocket is not 3310');
  }
  if (directive(text, 'LocalSocket') !== '/tmp/clamd.sock') {
    problems.push('LocalSocket is not /tmp/clamd.sock (clamdscan --ping reads it)');
  }
  if (directive(text, 'User') !== 'clamav') {
    problems.push('User is not clamav');
  }
  const address = directive(text, 'TCPAddr');
  if (address !== undefined && address !== '0.0.0.0') {
    problems.push('TCPAddr is not the default (file-service reaches clamd over the network)');
  }
  return problems;
}

/** What is wrong with a `clamav` service block of a databases compose file. */
function serviceProblems(service, scannerImage) {
  const problems = [];
  const image = String(service.image ?? '');
  if (!DIGEST_PINNED.test(image)) {
    problems.push(`image "${image}" is not pinned by version and digest`);
  }
  if (image !== scannerImage) {
    problems.push('image differs from highlight-clamav (bump both together)');
  }
  const volumes = service.volumes ?? [];
  if (!volumes.includes(MOUNT)) {
    problems.push(`no read-only directory mount ${MOUNT}`);
  }
  if (volumes.some((volume) => /\.conf(:|$)/u.test(String(volume)))) {
    problems.push('a single config file is mounted (it goes stale when git replaces the file)');
  }
  const command = (service.command ?? []).join('\n');
  const copy = command.indexOf('cp /etc/claw-clamd/clamd.conf /etc/clamav/clamd.conf || exit 1');
  const init = command.indexOf('/init &');
  if (copy === -1) {
    problems.push(
      'the command does not copy the config over /etc/clamav/clamd.conf, failing when it cannot',
    );
  } else if (init !== -1 && copy > init) {
    problems.push('the config is copied after /init has started clamd');
  }
  if (
    (service.environment ?? []).some((entry) => /^CLAMD_CONF_/u.test(String(entry))) ||
    command.includes('CLAMD_CONF_')
  ) {
    problems.push('limits set through CLAMD_CONF_* instead of the reviewed file');
  }
  return problems;
}

const PAIRS = [
  ['prod', 'docker/docker-compose.prod.databases.yml', 'docker/docker-compose.prod.services.yml'],
  ['dev', 'docker/docker-compose.dev.databases.yml', 'docker/docker-compose.dev.services.yml'],
];

for (const [name, databasesFile, servicesFile] of PAIRS) {
  const service = parse(raw(databasesFile)).services.clamav;
  const scanner = parse(raw(servicesFile)).services['highlight-clamav'];

  test(`${name}: file-service's clamav is pinned by digest, mounts the config directory and copies it before /init`, () => {
    assert.deepEqual(serviceProblems(service, scanner.image), []);
  });

  test(`${name}: everything else of the clamav service is as it was (name, restart, OOM, health check, watchdog, volume)`, () => {
    assert.equal(service.container_name, 'claw-clamav');
    assert.equal(service.restart, 'unless-stopped');
    assert.equal(service.oom_score_adj, -900);
    assert.deepEqual(service.entrypoint, ['/bin/sh', '-c']);
    assert.ok(
      service.volumes.includes('clamav-data:/var/lib/clamav'),
      'signatures keep their volume',
    );
    assert.ok(
      service.environment.includes('CLAMAV_NO_FRESHCLAMD=false'),
      'signatures keep updating',
    );
    assert.deepEqual(service.healthcheck, {
      test: ['CMD-SHELL', 'clamdscan --ping 1 || exit 1'],
      interval: '30s',
      timeout: '10s',
      retries: 5,
      start_period: '120s',
    });
    const command = service.command.join('\n');
    assert.match(command, /until clamdscan --ping 1 /u, 'the watchdog still waits for clamd');
    assert.match(command, /while clamdscan --ping 5:2 /u, 'the watchdog still watches clamd');
    assert.match(
      command,
      /exit 1\s*$/u,
      'it ends in a failure so the restart policy starts it again',
    );
    assert.equal(
      service.read_only,
      undefined,
      'the config is copied into the container filesystem',
    );
  });
}

test('the databases files and the Highlight scanner use the same image in prod and in dev', () => {
  const images = new Set(
    PAIRS.flatMap(([, databasesFile, servicesFile]) => [
      parse(raw(databasesFile)).services.clamav.image,
      parse(raw(servicesFile)).services['highlight-clamav'].image,
    ]),
  );
  assert.equal(images.size, 1, [...images].join(' | '));
});

test('clamd.conf closes the "OK for bytes that were not scanned" holes', () => {
  assert.deepEqual(confProblems(CONF), []);
});

test('the config directory has the file the mount points at, kept LF by git', () => {
  assert.ok(existsSync(repoPath(`${CONF_DIR}/clamd.conf`)));
  assert.match(raw('.gitattributes'), /^infra\/clamav-fileservice\/\* text eol=lf$/mu);
});

test('nothing but the reviewed file configures clamd for file-service: no installer or example sets CLAMD_CONF_', () => {
  for (const file of ['scripts/install.sh', 'scripts/install.ps1', '.env.example']) {
    assert.doesNotMatch(raw(file), /CLAMD_CONF_/u, file);
  }
});

// --- a spoiled copy is caught (the rules above are not vacuous) ----------------------------------------------------
const GOOD_SERVICE = parse(raw(PAIRS[0][1])).services.clamav;
const SCANNER_IMAGE = parse(raw(PAIRS[0][2])).services['highlight-clamav'].image;
const spoil = (change) => {
  const copy = JSON.parse(JSON.stringify(GOOD_SERVICE));
  change(copy);
  return serviceProblems(copy, SCANNER_IMAGE);
};

test('a floating tag, a digest-less tag or a different image is reported', () => {
  assert.notDeepEqual(
    spoil((s) => {
      s.image = 'clamav/clamav-debian:stable';
    }),
    [],
  );
  assert.notDeepEqual(
    spoil((s) => {
      s.image = 'clamav/clamav-debian:1.5.5';
    }),
    [],
  );
  assert.notDeepEqual(
    spoil((s) => {
      s.image = s.image.replace(/[0-9a-f]$/u, (digit) => (digit === '0' ? '1' : '0'));
    }),
    [],
    'a digest that is not highlight-clamav is reported',
  );
});

test('a missing mount, a single-file mount, a missing copy and a late copy are reported', () => {
  assert.notDeepEqual(
    spoil((s) => {
      s.volumes = s.volumes.filter((volume) => volume !== MOUNT);
    }),
    [],
  );
  assert.notDeepEqual(
    spoil((s) => {
      s.volumes = [
        ...s.volumes.filter((volume) => volume !== MOUNT),
        '../infra/clamav-fileservice/clamd.conf:/etc/clamav/clamd.conf:ro',
      ];
    }),
    [],
  );
  assert.notDeepEqual(
    spoil((s) => {
      s.command = [s.command.join('\n').replace(/^.*cp \/etc\/claw-clamd.*$/mu, '')];
    }),
    [],
  );
  assert.notDeepEqual(
    spoil((s) => {
      s.command = [
        s.command
          .join('\n')
          .replace(/^(.*cp \/etc\/claw-clamd.*)\n(.*\n)*?(\s*\/init &)$/mu, '$3\n$1'),
      ];
    }),
    [],
  );
  assert.notDeepEqual(
    spoil((s) => {
      s.environment = [...s.environment, 'CLAMD_CONF_AlertExceedsMax=yes'];
    }),
    [],
  );
});

test('a config without AlertExceedsMax yes, with a small limit or with MaxFileSize under MaxScanSize is reported', () => {
  assert.notDeepEqual(confProblems(CONF.replace(/^AlertExceedsMax yes$/mu, '')), []);
  assert.notDeepEqual(
    confProblems(CONF.replace(/^AlertExceedsMax yes$/mu, 'AlertExceedsMax no')),
    [],
  );
  for (const name of ['StreamMaxLength', 'MaxFileSize', 'MaxScanSize']) {
    assert.notDeepEqual(
      confProblems(CONF.replace(new RegExp(`^${name} .*$`, 'mu'), `${name} 100M`)),
      [],
      name,
    );
  }
  assert.notDeepEqual(
    confProblems(CONF.replace(/^MaxFileSize .*$/mu, 'MaxFileSize 2000000000')),
    [],
  );
  assert.notDeepEqual(confProblems(CONF.replace(/^TCPSocket .*$/mu, 'TCPSocket 3311')), []);
  assert.notDeepEqual(confProblems(CONF.replaceAll('\n', '\r\n')), []);
});
