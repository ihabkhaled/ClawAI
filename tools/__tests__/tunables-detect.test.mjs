import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import {
  analyzeText,
  classify,
  deadTunableEntries,
  evaluate,
  exemptionReason,
  freezable,
  isCandidatePath,
  tokenize,
  validateNote,
} from '../tunables/lib.mjs';

const PATH = 'apps/claw-x/src/a.constants.ts';
const run = (source) => analyzeText(PATH, source);
const names = (source) => run(source).map((f) => f.name);
const byName = (source, name) => run(source).find((f) => f.name === name);

test('tokenize splits SCREAMING_CASE and camelCase alike', () => {
  assert.deepEqual(tokenize('MAX_RETRIES_MS'), ['MAX', 'RETRIES', 'MS']);
  assert.deepEqual(tokenize('maxRetriesMs'), ['MAX', 'RETRIES', 'MS']);
  assert.deepEqual(tokenize('TTLSeconds'), ['TTL', 'SECONDS']);
  assert.deepEqual(tokenize('timeoutMS'), ['TIMEOUT', 'MS']);
});

test('every name form is detected', () => {
  const source = [
    'export const SESSION_TTL_SECONDS = 120;',
    'const maxRetries: number = 3;',
    'export const rateLimitPerMinute = 10 as const;',
    'export const RETRY_BACKOFF_MS = Object.freeze(250);',
    'export class Pool {',
    '  static readonly MAX_SIZE = 8;',
    '  private readonly idleTimeoutMs = 5_000;',
    '  public mutableLimit = 4;',
    '}',
    'export const LIMITS = {',
    '  chat: { maxMessages: 50 },',
    '  CACHE_TTL: 30,',
    '} as const;',
    'export const FROZEN = Object.freeze({ windowMs: 1000 });',
    'export const PLAN_QUOTA = { free: 3, pro: 30 };',
  ].join('\n');
  assert.deepEqual(names(source).sort(), [
    'FROZEN.windowMs',
    'LIMITS.CACHE_TTL',
    'LIMITS.chat.maxMessages',
    'PLAN_QUOTA.free',
    'PLAN_QUOTA.pro',
    'Pool.MAX_SIZE',
    'Pool.idleTimeoutMs',
    'RETRY_BACKOFF_MS',
    'SESSION_TTL_SECONDS',
    'maxRetries',
    'rateLimitPerMinute',
  ]);
});

test('initializers fold: separators, arithmetic, other constants, bigint, Math', () => {
  const source = [
    'const A_MS = 1_000;',
    'const B_MS = 5 * 60 * A_MS;',
    'const C_MAX = (B_MS / 1000) + 2 ** 3;',
    'const D_MAX = -5 + 0x10;',
    'const E_MAX = Math.min(C_MAX, 100);',
    'const F_MAX = 10n * 3n;',
    'const G_MAX = 1 << 4;',
    'const H_MAX = A_MS satisfies number;',
  ].join('\n');
  const value = (name) => byName(source, name).value;
  assert.equal(value('A_MS'), '1000');
  assert.equal(value('B_MS'), '300000');
  assert.equal(value('C_MAX'), '308');
  assert.equal(value('D_MAX'), '11');
  assert.equal(value('E_MAX'), '100');
  assert.equal(value('F_MAX'), '30n');
  assert.equal(value('G_MAX'), '16');
  assert.equal(value('H_MAX'), '1000');
});

test('things that are not a static number are never flagged', () => {
  const source = [
    "export const JSON_BODY_LIMIT = '100kb';",
    'export const MAX_FROM_ENV = Number(process.env.MAX) || 5;',
    'export const MAX_UNKNOWN = someFunction(5);',
    'export const MAX_DIVIDE = 1 / 0;',
    'export const MAX_A = MAX_B;',
    'export const MAX_B = MAX_A;',
    'export const PORT = 3000;',
    'export const BACKOFF_MS_LIST = [100, 200, 400];',
    'export const MAX_LABEL = `${5}`;',
    'export function f() {',
    '  const MAX_LOCAL = 5;',
    '  return MAX_LOCAL;',
    '}',
    'let MAX_MUTABLE = 5;',
  ].join('\n');
  assert.deepEqual(names(source), []);
});

test('defineSetting arguments and *.settings.ts files are never judged', () => {
  const inCall = [
    "export const MAX_X = defineSetting({ key: 'a', default: 5, maxRetries: 3 });",
    'export const SETTINGS = { a: defineSetting({ maxRetries: 3 }) };',
  ].join('\n');
  assert.deepEqual(names(inCall), []);
  assert.equal(isCandidatePath('apps/claw-x/src/chat.settings.ts'), false);
});

test('exemptions: indexes, digits, unit tables, status and code names, test-ish names', () => {
  const exempt = [
    'BAD_SAMPLE_RATE_INDEX',
    'maxRetryIdx',
    'MAX_OTP_DIGITS',
    'MS_PER_DAY',
    'maxBytesPerMb',
    'HTTP_STATUS_MAX',
    'ERROR_CODE_MAX',
    'MOCK_MAX_ROWS',
    'TEST_MAX_ROWS',
  ];
  for (const name of exempt) {
    assert.ok(exemptionReason(name), `${name} should be exempt`);
    assert.equal(byName(`const ${name} = 5;`, name).exempt !== null, true, name);
  }
});

test('names that sound exempt but are real tunables stay flagged', () => {
  for (const name of [
    'PAIR_INIT_RATE_LIMIT_PER_MINUTE',
    'MAX_REQUESTS_PER_MINUTE',
    'UPLOAD_MAX_BYTES',
    'HTTP_TIMEOUT_MS',
  ]) {
    assert.equal(exemptionReason(name), null, name);
    assert.equal(byName(`const ${name} = 5;`, name).exempt, null, name);
  }
});

test('which files are candidates', () => {
  assert.equal(isCandidatePath('apps/claw-x/src/a.ts'), true);
  assert.equal(isCandidatePath('packages/shared-types/src/deep/a.ts'), true);
  for (const path of [
    'apps/claw-x/src/__tests__/a.ts',
    'apps/claw-x/src/a.spec.ts',
    'apps/claw-x/src/a.test.ts',
    'apps/claw-x/src/a.d.ts',
    'apps/claw-x/src/generated/a.ts',
    'apps/claw-x/src/prisma/a.ts',
    'apps/claw-x/scripts/a.ts',
    'apps/claw-x/src/scripts/a.ts',
    'apps/claw-x/src/a.tsx',
    'apps/claw-x/lib/a.ts',
    'tools/a.ts',
    '.claude/worktrees/w/apps/claw-x/src/a.ts',
  ]) {
    assert.equal(isCandidatePath(path), false, path);
  }
});

test('note validation accepts real reasons and rejects boilerplate', () => {
  assert.equal(validateNote('wire', 'Stripe rejects metadata keys longer than this'), null);
  assert.equal(validateNote('provider-limit', 'OpenAI caps a request at this many inputs'), null);
  assert.match(validateNote('nonsense', 'a real long reason goes right here'), /unknown category/u);
  assert.match(validateNote('wire', 'tunable'), /at least 4/u);
  assert.match(validateNote('wire', 'default because needed'), /at least 4/u);
  assert.match(validateNote('wire', 'default for now because needed'), /boilerplate/u);
  assert.match(validateNote('wire', 'misc misc misc misc misc'), /at least 4/u);
  assert.match(validateNote('wire', 'TODO move this to a setting later on'), /boilerplate/u);
  assert.match(validateNote('wire', 'fine for now but a real sentence here'), /boilerplate/u);
  assert.match(validateNote('math', 'too short'), /at least 4/u);
});

test('an invariant note above, trailing, block-form or multi-line is found; a distant one is not', () => {
  const source = [
    '// invariant(wire): the protocol frame size is fixed by the peer',
    'export const MAX_FRAME_BYTES = 1024;',
    '',
    'export const MAX_TRAILING = 7; // invariant(db-column): varchar width of the stored column',
    '',
    '/* invariant(security): argon2 minimum memory cost from the OWASP guidance */',
    'export const MIN_MEMORY = 19456;',
    '',
    '// invariant(unit): seconds in a day is a calendar fact',
    '// that never changes whatever product decides',
    'export const DAY_SECONDS = 86400;',
    '',
    '// invariant(math): this one is separated from its constant by a blank line',
    '',
    'export const MAX_FAR = 9;',
    'export const MAX_PLAIN = 9;',
  ].join('\n');
  const state = (name) => {
    const { note } = byName(source, name);
    return note === null ? 'none' : note.ok ? note.category : 'invalid';
  };
  assert.equal(state('MAX_FRAME_BYTES'), 'wire');
  assert.equal(state('MAX_TRAILING'), 'db-column');
  assert.equal(state('MIN_MEMORY'), 'security');
  assert.equal(state('DAY_SECONDS'), 'unit');
  assert.equal(state('MAX_FAR'), 'none');
  assert.equal(state('MAX_PLAIN'), 'none');
});

test('a note on the object statement covers its properties; a bad note is reported, not trusted', () => {
  const source = [
    '// invariant(provider-limit): Gemini documents these per request ceilings',
    'export const GEMINI_LIMITS = { maxImages: 16, maxFiles: 10 };',
    '',
    '// invariant(wire): todo',
    'export const MAX_BAD = 3;',
  ].join('\n');
  assert.equal(byName(source, 'GEMINI_LIMITS.maxImages').note.ok, true);
  assert.equal(byName(source, 'GEMINI_LIMITS.maxFiles').note.category, 'provider-limit');
  const bad = byName(source, 'MAX_BAD');
  assert.equal(bad.note.ok, false);
  assert.equal(classify(bad, {}), 'invalid-note');
});

test('CRLF input gives the same findings and line numbers as LF', () => {
  const lf = [
    '// invariant(wire): the protocol frame size is fixed by the peer',
    'export const MAX_FRAME_BYTES = 1024;',
    'export const MAX_ROWS = 5;',
  ].join('\n');
  const crlf = lf.replaceAll('\n', '\r\n');
  assert.deepEqual(run(crlf), run(lf));
  assert.equal(byName(crlf, 'MAX_ROWS').line, 3);
  assert.equal(byName(crlf, 'MAX_FRAME_BYTES').note.ok, true);
});

test('classify: new, legacy, changed, noted, exempt', () => {
  const finding = byName('export const MAX_ROWS = 5;', 'MAX_ROWS');
  assert.equal(classify(finding, {}), 'new');
  assert.equal(classify(finding, { [finding.key]: '5' }), 'legacy');
  assert.equal(classify(finding, { [finding.key]: '4' }), 'changed');
  const noted = byName(
    '// invariant(wire): fixed by the upstream protocol spec\nexport const MAX_ROWS = 5;',
    'MAX_ROWS',
  );
  assert.equal(classify(noted, {}), 'noted');
  assert.equal(classify(byName('const MAX_OTP_DIGITS = 5;', 'MAX_OTP_DIGITS'), {}), 'exempt');
});

test('evaluate names file:line, constant, value and the fix for each failure', () => {
  const findings = run('export const MAX_ROWS = 5;\nexport const MAX_COLS = 6;');
  const entries = { [findings[1].key]: '6' };
  const { counts, failures } = evaluate([{ path: PATH, findings }], () => entries);
  assert.equal(counts.legacy, 1);
  assert.equal(failures.length, 1);
  assert.match(failures[0].message, /a\.constants\.ts:1 {2}MAX_ROWS = 5/u);
  assert.match(
    failures[0].message,
    /convert to a registry setting: see skills\/convert-a-constant-to-a-setting\.md/u,
  );
  assert.match(failures[0].message, /invariant\(<category>\): <why>/u);
});

test('a baselined constant whose value changed fails with "make it a registry setting"', () => {
  const findings = run('export const MAX_ROWS = 6;');
  const { failures } = evaluate([{ path: PATH, findings }], () => ({ [findings[0].key]: '5' }));
  assert.equal(failures.length, 1);
  assert.match(failures[0].message, /froze 5/u);
  assert.match(failures[0].message, /registry setting/u);
});

test('deadTunableEntries prunes entries whose constant or file is gone and never adds', () => {
  const entries = {
    'apps/claw-x/src/gone.ts::MAX_A': '1',
    'apps/claw-x/src/kept.ts::MAX_B': '2',
    'apps/claw-x/src/kept.ts::MAX_C': '3',
    'apps/claw-x/src/untouched.ts::MAX_D': '4',
  };
  const dead = deadTunableEntries(entries, {
    inIndex: (path) => path !== 'apps/claw-x/src/gone.ts',
    liveKeys: (path) =>
      path === 'apps/claw-x/src/kept.ts' ? new Set(['apps/claw-x/src/kept.ts::MAX_B']) : null,
  });
  assert.deepEqual(dead, ['apps/claw-x/src/gone.ts::MAX_A', 'apps/claw-x/src/kept.ts::MAX_C']);
});

test('a limit in characters is judged like any other limit', () => {
  for (const name of ['REPLY_MAX_CHARS', 'quoteMinChars', 'READABILITY_CHAR_THRESHOLD']) {
    assert.equal(exemptionReason(name), null, name);
    assert.equal(classify(byName(`const ${name} = 5;`, name), {}), 'new', name);
    const bad = byName(
      `// invariant(display): the widest line a card can show\nconst ${name} = 5;`,
      name,
    );
    assert.equal(classify(bad, {}), 'invalid-note', name);
  }
});

test('an unknown note category never passes because of the name', () => {
  for (const name of ['MAX_RATE_INDEX', 'MS_PER_DAY', 'HTTP_STATUS_MAX', 'MAX_OTP_DIGITS']) {
    const source = `// invariant(display): the widest line a card can show\nconst ${name} = 5;`;
    const finding = byName(source, name);
    assert.equal(classify(finding, {}), 'invalid-note', name);
    assert.equal(classify(finding, { [finding.key]: '5' }), 'legacy', name);
    assert.deepEqual(freezable([finding]), [finding], name);
  }
  const good = byName('// invariant(math): digits\nconst MAX_OTP_DIGITS = 6;', 'MAX_OTP_DIGITS');
  assert.equal(classify(good, {}), 'exempt');
});

test('a status, code or test-like word never hides a duration, a byte size or an item count', () => {
  for (const name of [
    'DEVICE_CODE_TTL_SECONDS',
    'FILE_STATUS_POLL_MS',
    'FAKE_CRAWLER_WINDOW_MS',
    'SPEC_MAX_BYTES',
    'SETTINGS_MAX_ARRAY_ITEMS',
    'maxTestRunTimeout',
  ]) {
    assert.equal(exemptionReason(name), null, name);
  }
  assert.ok(exemptionReason('MPEG_BAD_SAMPLE_RATE_INDEX'));
  assert.ok(exemptionReason('MS_PER_SECOND'));
});

test('a name with LENGTH, LIMITS, THRESHOLDS, SIZE, BYTES or COUNT is judged', () => {
  for (const name of [
    'MAX_NAME_LENGTH',
    'previewLength',
    'RETRY_LIMITS',
    'SCORE_THRESHOLDS',
    'PAGE_SIZE',
    'headerBytes',
    'SOURCE_COUNT',
    'WORKER_CONCURRENCY',
    'TREE_DEPTH',
  ]) {
    assert.equal(exemptionReason(name), null, name);
    assert.equal(classify(byName(`const ${name} = 5;`, name), {}), 'new', name);
  }
});

test('a property of an object named LIMITS is judged', () => {
  const source = 'export const PLAN_LIMITS = { free: 3, pro: 30 };';
  assert.deepEqual(names(source), ['PLAN_LIMITS.free', 'PLAN_LIMITS.pro']);
});

test('a label word never hides a length, a size or a count', () => {
  for (const name of ['CODE_LENGTH', 'MAX_CODE_SIZE', 'STATUS_COUNT', 'MAX_TEST_LIMITS']) {
    assert.equal(exemptionReason(name), null, name);
  }
});
