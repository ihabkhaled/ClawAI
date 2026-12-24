import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// TD-032: every HTTP service states its own JSON body limit. Left to the framework it is 100 kB, which
// nobody chose and which silently refused real requests (prompts with images to ollama-service, command
// output to agent-service). The table below is the record: a new service, a dropped call or a changed
// number is a red test until the table (and technical-debt.md TD-032) is updated with the reason.
const root = path.resolve(import.meta.dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// Not Nest HTTP apps: the web app, the editor extension, the watchdog (a plain `node:http` server whose two body
// readers are capped at 64 KiB and 4 KiB), and the convert worker (a plain `node:http` server that reads no JSON
// body: a job is a binary frame, and the last test of this file pins its caps).
const NOT_EXPRESS = new Set([
  'claw-frontend',
  'claw-coding-agent',
  'claw-security-watchdog',
  'claw-convert-worker',
]);

const singleLimit = (file, needle = "const JSON_BODY_LIMIT = '100kb';") => ({
  wiring: [file, /\.useBodyParser\('json', \{ limit: (?:LIVE_)?JSON_BODY_LIMIT \}\)/],
  limits: [[needle.file ?? file, needle.text ?? needle]],
});

const raised = (service, ...routes) => {
  const app = `apps/claw-${service}-service/src`;
  const constants = `${app}/app/constants/body-limit.constants.ts`;
  return {
    wiring: [`${app}/main.ts`, /^\s*configureBodyParser\(app\);/m],
    utility: `${app}/app/utilities/body-parser.utility.ts`,
    limits: [
      [constants, "export const JSON_BODY_LIMIT = '100kb';"],
      ...routes.map(([name, limit]) => [constants, `export const ${name} = '${limit}';`]),
    ],
  };
};

const RECORDED = new Map([
  // ----- 100 kB everywhere -----
  ['claw-audit-service', singleLimit('apps/claw-audit-service/src/main.ts')],
  ['claw-client-logs-service', singleLimit('apps/claw-client-logs-service/src/main.ts')],
  ['claw-connector-service', singleLimit('apps/claw-connector-service/src/main.ts')],
  ['claw-health-service', singleLimit('apps/claw-health-service/src/main.ts')],
  ['claw-payment-service', singleLimit('apps/claw-payment-service/src/main.ts')],
  [
    'claw-live-service',
    singleLimit('apps/claw-live-service/src/app/live-api.bootstrap.ts', {
      file: 'apps/claw-live-service/src/app/constants/body-limit.constants.ts',
      text: "export const LIVE_JSON_BODY_LIMIT = '100kb';",
    }),
  ],
  // ----- 100 kB, with named routes that carry more -----
  ['claw-agent-service', raised('agent', ['COMMAND_OUTPUT_BODY_LIMIT', '1mb'])],
  [
    'claw-auth-service',
    raised('auth', ['CREDIT_JOB_BODY_LIMIT', '512kb'], ['PLAN_MODEL_ACCESS_BODY_LIMIT', '256kb']),
  ],
  // The batch route is signed, so it is read raw (256 KiB, as at nginx); every other body is a short form.
  [
    'claw-incident-service',
    {
      wiring: [
        'apps/claw-incident-service/src/main.ts',
        /useBodyParser\('raw', \{\s*limit: INCIDENT_BODY_CEILING_BYTES,\s*inflate: false,[\s\S]*useBodyParser\('json', \{ limit: INCIDENT_FORM_BODY_BYTES, inflate: false \}\)/,
      ],
      limits: [
        [
          'apps/claw-incident-service/src/modules/incidents/constants/incident-event-contract.constants.ts',
          'export const INCIDENT_BODY_CEILING_BYTES = 262_144;',
        ],
        [
          'apps/claw-incident-service/src/modules/incidents/constants/incident-event-contract.constants.ts',
          'export const INCIDENT_FORM_BODY_BYTES = 65_536;',
        ],
      ],
    },
  ],
  ['claw-llamacpp-service', raised('llamacpp', ['INFERENCE_BODY_LIMIT', '8mb'])],
  ['claw-ollama-service', raised('ollama', ['INFERENCE_BODY_LIMIT', '75mb'])],
  ['claw-plugin-service', raised('plugin', ['CURATED_ENTRY_BODY_LIMIT', '2mb'])],
  [
    'claw-research-service',
    {
      ...raised('research', ['INTERNAL_BODY_LIMIT', '256kb']),
      // main.ts only picks the role (RESEARCH_ROLE); the API program sets the limit
      wiring: [
        'apps/claw-research-service/src/app/research-api.bootstrap.ts',
        /^\s*configureBodyParser\(app\);/m,
      ],
    },
  ],
  ['claw-routing-service', raised('routing', ['MESSAGE_BODY_LIMIT', '1mb'])],
  ['claw-server-logs-service', raised('server-logs', ['CONTAINER_INGEST_BODY_LIMIT', '1mb'])],
  // ----- one larger limit for the whole service -----
  [
    'claw-chat-service',
    {
      wiring: ['apps/claw-chat-service/src/main.ts', /^\s*configureChatBodyParser\(app\);/m],
      limits: [
        [
          'apps/claw-chat-service/src/app/constants/http.constants.ts',
          'CHAT_REQUEST_BODY_LIMIT_BYTES = 1_048_576;',
        ],
        [
          'apps/claw-chat-service/src/app/constants/http.constants.ts',
          'CHAT_INTERNAL_GENERATE_BODY_LIMIT_BYTES = 6 * 1_048_576;',
        ],
      ],
    },
  ],
  [
    'claw-file-generation-service',
    {
      wiring: [
        'apps/claw-file-generation-service/src/main.ts',
        /\.useBodyParser\('json', \{ limit: JSON_BODY_LIMIT_BYTES \}\)/,
      ],
      limits: [
        [
          'apps/claw-file-generation-service/src/common/constants/http.constants.ts',
          'JSON_BODY_LIMIT_BYTES = 8 * 1024 * 1024;',
        ],
      ],
    },
  ],
  [
    'claw-file-service',
    {
      wiring: ['apps/claw-file-service/src/main.ts', /^\s*applyBodyParsing\(app,/m],
      limits: [
        [
          'apps/claw-file-service/src/common/constants/whole-file-memory.constants.ts',
          "REQUEST_JSON_BODY_LIMIT = '75mb';",
        ],
      ],
    },
  ],
  [
    'claw-image-service',
    {
      wiring: [
        'apps/claw-image-service/src/main.ts',
        /\.useBodyParser\('json', \{ limit: '75mb' \}\)/,
      ],
      limits: [],
    },
  ],
  [
    'claw-memory-service',
    {
      wiring: [
        'apps/claw-memory-service/src/main.ts',
        /\.useBodyParser\('json', \{ limit: MEMORY_SERVICE_BODY_LIMIT \}\)/,
      ],
      limits: [
        [
          'apps/claw-memory-service/src/common/constants/content-limits.constants.ts',
          "MEMORY_SERVICE_BODY_LIMIT = '4mb';",
        ],
      ],
    },
  ],
  [
    'claw-thread-generation-service',
    singleLimit(
      'apps/claw-thread-generation-service/src/main.ts',
      "const JSON_BODY_LIMIT = '16mb';",
    ),
  ],
  [
    'claw-threads-service',
    singleLimit('apps/claw-threads-service/src/main.ts', "const JSON_BODY_LIMIT = '8mb';"),
  ],
  [
    'claw-workspace-service',
    {
      wiring: [
        'apps/claw-workspace-service/src/main.ts',
        /app\.use\(json\(\{ limit: '10mb' \}\)\);/,
      ],
      limits: [],
    },
  ],
]);

test('every Nest service has a recorded JSON body limit', () => {
  const services = fs
    .readdirSync(path.join(root, 'apps'))
    .filter((name) => name.startsWith('claw-') && !NOT_EXPRESS.has(name))
    .filter((name) => fs.existsSync(path.join(root, 'apps', name, 'src', 'main.ts')))
    .sort();
  assert.deepEqual(
    services,
    [...RECORDED.keys()].sort(),
    'a service with no recorded JSON body limit (or a stale entry): set one and record it (TD-032)',
  );
});

for (const [service, record] of RECORDED) {
  test(`${service} sets the JSON body limit it records`, () => {
    const [file, call] = record.wiring;
    assert.match(read(file), call, `${file} no longer sets its JSON body limit`);
    for (const [limitFile, text] of record.limits) {
      assert.ok(read(limitFile).includes(text), `${limitFile} no longer holds: ${text}`);
    }
  });

  if (record.utility !== undefined) {
    // A raised limit is for named routes only; a global one would hand it to anonymous callers.
    test(`${service} raises the limit only for named routes`, () => {
      const source = read(record.utility);
      assert.match(source, /useBodyParser\('json', \{ limit: JSON_BODY_LIMIT \}\)/);
      const mounts = source.match(/app\.use\([^;]*raisedBodyParser\(/g) ?? [];
      assert.ok(mounts.length > 0, 'no raised route is mounted');
      for (const mount of mounts) {
        assert.match(
          mount,
          /app\.use\(\s*[A-Z_]+_ROUTE,/,
          `a raised parser without a route: ${mount}`,
        );
      }
    });
  }
}

test('claw-convert-worker caps the header of a job and the bytes it accepts', () => {
  const protocol = read('packages/shared-convert/src/protocol/protocol.constants.ts');
  assert.ok(protocol.includes('MAX_HEADER_BYTES = 1_048_576;'), 'the one JSON part: 1 MiB');
  const frame = read('packages/shared-convert/src/protocol/frame.utility.ts');
  assert.match(frame, /length === 0 \|\| length > MAX_HEADER_BYTES/u);
  const handler = read('apps/claw-convert-worker/src/core/http/job-handler.ts');
  // Never the limits a caller sent as they are: they are clamped to the maximum of each setting.
  assert.match(handler, /clampJobLimits\(header\.limits\)/u);
});
