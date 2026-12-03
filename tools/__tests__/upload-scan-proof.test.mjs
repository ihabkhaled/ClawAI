import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

// scripts/qa/upload-scan-proof.mjs is the dynamic proof that every upload entry point scans and fails closed. This
// test needs no network and no Docker: it proves the script's own safety (it never leaves the local stack), that the
// EICAR string assembles correctly from its two halves, and that the pure helpers behave.
const SCRIPT = repoPath('scripts/qa/upload-scan-proof.mjs');
const lib = await import(pathToFileURL(repoPath('scripts/qa/upload-scan-proof.lib.mjs')).href);

function runScript(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', timeout: 20_000 });
}

test('the EICAR string assembles from two halves into the public 68-byte test file', () => {
  const [first, second] = lib.EICAR_HALVES;
  assert.equal(lib.eicar().length, lib.EICAR_BYTES);
  assert.equal(lib.eicar().toString('latin1'), first + second);
  // The public MD5 of the EICAR file: ClamAV's own whole-file signature is this hash.
  assert.equal(lib.md5(lib.eicar()), lib.EICAR_MD5);
  assert.ok(lib.eicar().toString('latin1').startsWith('X5O!P%@AP[4'));
  assert.ok(lib.eicar().toString('latin1').endsWith('STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'));
});

test('neither half is the test string, and no source file spells it contiguously', async () => {
  const { readFileSync } = await import('node:fs');
  const whole = lib.eicar().toString('latin1');
  for (const half of lib.EICAR_HALVES) assert.notEqual(half, whole);
  for (const file of [
    'scripts/qa/upload-scan-proof.mjs',
    'scripts/qa/upload-scan-proof.lib.mjs',
    'tools/__tests__/upload-scan-proof.test.mjs',
    'docs/11-runbooks/runbook-upload-scan-proof.md',
  ]) {
    const text = readFileSync(repoPath(file), 'utf8');
    assert.equal(text.includes(whole), false, `${file} must not carry the contiguous test string`);
    assert.equal(
      text.includes(`EICAR${'-STANDARD-ANTIVIRUS'}`),
      false,
      `${file} must not carry the second half whole`,
    );
  }
});

test('the marker signature line is a valid ClamAV .ndb line for a harmless marker', () => {
  const line = lib.markerSignatureLine();
  const [name, target, offset, hex] = line.trim().split(':');
  assert.equal(name, lib.MARKER_SIGNATURE_NAME);
  assert.equal(target, '0');
  assert.equal(offset, '*');
  assert.equal(Buffer.from(hex, 'hex').toString('latin1'), lib.marker().toString('latin1'));
  assert.ok(lib.marker().length >= 32, 'a short marker would be an unreliable signature');
});

test('assertLocalBase accepts only the developer machine', () => {
  for (const ok of [
    'https://claw.local/api/v1',
    'http://localhost:4006/api/v1',
    'https://127.0.0.1:4006',
    'http://[::1]:3000',
  ]) {
    assert.doesNotThrow(() => lib.assertLocalBase(ok), ok);
  }
  for (const bad of [
    'https://example.com/api/v1',
    'https://claw.local.evil.example/api/v1',
    'https://evil.example/claw.local',
    'https://claw.local@evil.example/api/v1',
    'https://user:pw@claw.local/api/v1',
    'ftp://claw.local/x',
    'not a url',
    '',
    'https://10.0.0.5/api/v1',
    'https://api.example.org',
  ]) {
    assert.throws(() => lib.assertLocalBase(bad), lib.UnsafeTargetError, bad);
  }
});

test('the script refuses a non-local base URL before it does anything, even with --dry-run', () => {
  for (const args of [
    ['--base=https://example.com/api/v1'],
    ['--base=https://claw.local.evil.example/api/v1', '--dry-run'],
    ['--dry-run', '--file-service-direct=https://example.com'],
  ]) {
    const run = runScript(args);
    assert.equal(run.status, 2, `${args.join(' ')} -> ${run.stderr}`);
    assert.match(run.stderr, /REFUSED/u);
    assert.equal(run.stdout.includes('Plan'), false, 'a refused run must not print a plan');
  }
});

test('the ClamAV endpoint must be a local host:port', () => {
  assert.deepEqual(lib.parseLocalEndpoint('127.0.0.1:3310'), { host: '127.0.0.1', port: 3310 });
  assert.throws(() => lib.parseLocalEndpoint('clamav.example.com:3310'), lib.UnsafeTargetError);
  assert.throws(() => lib.parseLocalEndpoint('127.0.0.1:99999'), lib.UnsafeTargetError);
  assert.throws(() => lib.parseLocalEndpoint('127.0.0.1'), lib.UnsafeTargetError);
});

test('--dry-run prints the plan, sends nothing and exits 0', () => {
  const run = runScript(['--dry-run']);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /nothing is sent, nothing is stopped/u);
  assert.match(run.stdout, /68 bytes \(expected 68\), md5 matches the public test file/u);
  for (const group of [
    'files-upload',
    'files-chunked',
    'files-extract-text',
    'files-transcribe-text',
    'artifacts',
    'feedback',
    'plugin-import',
    'workspace-action',
    'live-audio',
    'highlight-upload',
    'outage',
  ]) {
    assert.match(run.stdout, new RegExp(`${group}:`, 'u'), `plan lists ${group}`);
  }
  assert.equal(
    run.stdout.includes(lib.eicar().toString('latin1')),
    false,
    'the plan never prints the test string',
  );
});

test('parseArgs reads the documented options and reports the unknown ones', () => {
  const parsed = lib.parseArgs([
    '--dry-run',
    '--no-outage',
    '--test-signature',
    '--internal',
    '--strict',
    '--only=a,b',
    '--bogus',
  ]);
  assert.equal(parsed.dryRun, true);
  assert.equal(parsed.outage, false);
  assert.equal(parsed.testSignature, true);
  assert.equal(parsed.internal, true);
  assert.equal(parsed.strict, true);
  assert.deepEqual(parsed.only, ['a', 'b']);
  assert.deepEqual(parsed.unknown, ['--bogus']);
  assert.equal(lib.parseArgs([]).base, lib.DEFAULT_BASE);
  assert.equal(lib.parseArgs([]).outage, true);
});

test('summarize: SKIPPED is never PASS, a FAIL always fails, --strict fails on SKIPPED', () => {
  const pass = { verdict: lib.VERDICT.PASS };
  const fail = { verdict: lib.VERDICT.FAIL };
  const skipped = { verdict: lib.VERDICT.SKIPPED };
  assert.equal(lib.summarize([pass, pass]).exitCode, 0);
  assert.equal(lib.summarize([pass, fail]).exitCode, 1);
  assert.equal(lib.summarize([pass, skipped]).exitCode, 0);
  assert.equal(lib.summarize([pass, skipped], true).exitCode, 1);
  const summary = lib.summarize([pass, skipped, skipped]);
  assert.equal(summary.pass, 1);
  assert.equal(summary.skipped, 2);
  assert.match(summary.line, /SKIPPED is not PASS/u);
  assert.doesNotMatch(lib.summarize([pass]).line, /SKIPPED is not PASS/u);
});

test('error codes are read from whichever field a service uses, and classified', () => {
  assert.equal(
    lib.errorCodeOf({ code: 'FILE_SECURITY_CHECK_FAILED' }),
    'FILE_SECURITY_CHECK_FAILED',
  );
  assert.equal(
    lib.errorCodeOf({ errorCode: 'PLUGIN_IMPORT_SCAN_REJECTED' }),
    'PLUGIN_IMPORT_SCAN_REJECTED',
  );
  assert.equal(lib.errorCodeOf(null), '');
  assert.equal(lib.errorCodeOf({ code: 7 }), '');
  for (const code of [
    'FILE_SECURITY_CHECK_FAILED',
    'PLUGIN_IMPORT_SCAN_REJECTED',
    'HIGHLIGHT_UPLOAD_INFECTED',
  ]) {
    assert.match(code, lib.SECURITY_REFUSAL);
  }
  for (const code of ['ANTIVIRUS_UNAVAILABLE', 'HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE']) {
    assert.match(code, lib.SCANNER_UNAVAILABLE);
  }
  assert.doesNotMatch('TRANSCRIBE_READ_MEDIA_UNREADABLE', lib.SECURITY_REFUSAL);
  assert.doesNotMatch('LIVE_CAPTURE_AUDIO_INVALID', lib.SECURITY_REFUSAL);
});

test('payload builders produce well-formed bytes', () => {
  // A zip: local header, central directory, end record, and the stored member readable back.
  const zip = lib.buildZip([
    { name: 'a.txt', data: 'hello' },
    { name: 'b/c.txt', data: lib.eicar() },
  ]);
  assert.equal(zip.readUInt32LE(0), 0x04_03_4b_50);
  assert.equal(zip.readUInt32LE(zip.length - 22), 0x06_05_4b_50);
  assert.equal(zip.readUInt16LE(zip.length - 22 + 10), 2);
  assert.ok(
    zip.includes(lib.eicar()),
    'a stored member keeps its bytes whole, which is what ClamAV needs',
  );
  assert.equal(lib.crc32(Buffer.from('123456789')), 0xcb_f4_39_26);
  // A WAV: RIFF/WAVE, PCM16 mono 16 kHz, exactly one second.
  const wav = lib.buildWav(1, lib.marker());
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.readUInt32LE(24), 16_000);
  assert.equal(wav.readUInt32LE(40), 32_000);
  assert.equal(wav.length, 44 + 32_000);
  assert.ok(wav.includes(lib.marker()));
  assert.throws(() => lib.buildWav(1, Buffer.alloc(40_000)), RangeError);
  // A PNG: signature, IHDR, IDAT, IEND, then an optional trailer.
  const png = lib.buildPng(lib.marker());
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(png.includes(Buffer.from('IEND')));
  assert.ok(png.includes(lib.marker()));
  // An MP4-looking file has ftyp at offset 4.
  assert.equal(lib.buildMp4Like().toString('ascii', 4, 8), 'ftyp');
  assert.equal(
    lib
      .buildRtf('x')
      .toString('latin1')
      .startsWith(String.fromCharCode(123, 92) + 'rtf1'),
    true,
  );
  assert.equal(
    lib.sha256(Buffer.from('')),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  );
});

test('the plugin and docx payloads are zips with the expected parts', () => {
  const plugin = lib.buildPluginZip([{ name: 'notes.txt', data: 'extra' }]);
  for (const part of ['.claude-plugin/plugin.json', 'skills/proof/SKILL.md', 'notes.txt']) {
    assert.ok(plugin.includes(Buffer.from(part)), part);
  }
  const docx = lib.buildDocx('hello', [{ name: 'notes.txt', data: 'extra' }]);
  for (const part of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'notes.txt']) {
    assert.ok(docx.includes(Buffer.from(part)), part);
  }
});
