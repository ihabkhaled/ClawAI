#!/usr/bin/env node
/**
 * The archive password requests of chat (ADR-312: open, hand back, pack again) against the running
 * test stack (stack/README.md), and the same archives through the convert worker's archive engine.
 * 7-Zip in a throwaway container makes the sources and opens the results. Passwords are made up.
 *
 *   node scripts/qa/file-studio/archive-password-flow.mjs [--user 6] [--image claw-convert-system:latest]
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  call,
  downloadFile,
  pickUser,
  readArgs,
  service,
  sleep,
  upload,
  URLS,
} from './stack/lib.mjs';

const args = readArgs(process.argv.slice(2));
const user = pickUser(args.user ?? '6');
const stranger = pickUser(user.n === 7 ? '6' : '7');
const image = args.image ?? 'claw-convert-system:latest';
const root = mkdtempSync(path.join(tmpdir(), 'archive-flow-'));
chmodSync(root, 0o777);

const [FIRST, NEXT, ARABIC] = ['first-1 $x', 'next-2', 'كلمة سر 🔑'];
const FILES = { 'تقرير.csv': 'name,city\nMona,القاهرة\n', 'notes/خطة.txt': 'اجتماع الأحد\n' };
const ONE = { 'خطة.txt': FILES['notes/خطة.txt'] };

function sevenZip(cwd, argv) {
  const command = ['run', '--rm', '--network', 'none', '-e', 'LC_ALL=C.UTF-8', '-v', `${root}:/w`];
  const inside = ['-w', path.posix.join('/w', cwd), '--entrypoint', '7zz', image, ...argv];
  const done = spawnSync('docker', [...command, ...inside], { windowsHide: true });
  return { ok: done.status === 0, text: done.stdout.toString('utf8') };
}

let made = 0;
/** Uploads an archive of these files, made by 7-Zip with these options. */
async function locked(name, files, options) {
  made += 1;
  const folder = path.join(root, `source-${String(made)}`);
  for (const [entry, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(folder, entry)), { recursive: true });
    writeFileSync(path.join(folder, entry), content);
  }
  mkdirSync(path.join(root, `made-${String(made)}`));
  const target = `../made-${String(made)}/${name}`;
  if (!sevenZip(`source-${String(made)}`, ['a', '-bd', ...options, target, '.']).ok) {
    throw new Error(`7-Zip could not make ${name}`);
  }
  return upload(user, path.join(root, `made-${String(made)}`, name));
}

async function ask(fileId, body, as = user) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const answer = await call(`${URLS.file}/internal/files/${fileId}/archive-operation`, {
      method: 'POST',
      headers: service(),
      body: { userId: as.id, passwords: [], protection: 'NONE', ...body },
    });
    if (answer.code !== 'STILL_PROCESSING') return answer;
    await sleep(1000);
  }
  throw new Error('still processing after 30 seconds');
}

let failed = 0;
async function step(name, body) {
  try {
    await body();
    console.log(`ok    ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL  ${name}: ${error.message}`);
  }
}
function same(got, wanted) {
  const [left, right] = [JSON.stringify(got), JSON.stringify(wanted)];
  if (left !== right) throw new Error(`wanted ${right}, got ${left}`);
}

/** Downloads the delivered archive; it opens with this password and with no other. */
async function opens({ output }, password, files) {
  const folder = `got-${output.fileId}`;
  const got = await downloadFile(user, output.fileId, output.filename, path.join(root, folder));
  const name = path.basename(got.path);
  same(sevenZip(folder, ['t', '-pwrong', '--', name]).ok, false);
  for (const [entry, content] of Object.entries(files)) {
    const read = ['x', '-so', '-spd', `-p${password}`, '--', name, entry];
    same(sevenZip(folder, read).text, content);
  }
}

const transform = (fileId, outputFormat, passwords) =>
  call(`${URLS.file}/internal/files/transform`, {
    method: 'POST',
    headers: service(),
    body: {
      userId: user.id,
      reservation: {
        userMessageId: `archive-flow-${fileId}-${outputFormat}`,
        operationIndex: 0,
        regenerateCounter: 0,
      },
      action: 'archive',
      sources: [{ fileId }],
      texts: [],
      outputFormats: [outputFormat],
      ops: Object.keys(passwords).map((mode) => ({ type: 'password', mode, passwordRef: mode })),
      secrets: passwords,
    },
  });

try {
  const zip = await locked('ملفات.zip', FILES, ['-tzip', '-mem=AES256', `-p${FIRST}`]);
  await step('a locked zip is known as locked, and not to a stranger', async () => {
    await ask(zip, { action: 'UNLOCK' });
    const state = `${URLS.file}/internal/files/${zip}/archive-state?userId=`;
    same((await call(state + user.id, { headers: service() })).locked, true);
    const other = await ask(zip, { action: 'UNLOCK' }, stranger).catch((error) => error.status);
    same(other, 404);
  });
  await step('no password, a wrong one, the right one among others', async () => {
    same((await ask(zip, { action: 'UNLOCK' })).code, 'PASSWORD_REQUIRED');
    same((await ask(zip, { action: 'UNLOCK', passwords: ['nope'] })).code, 'WRONG_PASSWORD');
    const { code, sourcePasswordIndex: at } = await ask(zip, {
      action: 'UNLOCK',
      passwords: ['nope', FIRST],
    });
    same([code, at], ['UNLOCKED', 1]);
  });
  const again = { action: 'REPACKAGE', passwords: [FIRST], protection: 'PASSWORD' };
  await step('packed again as a zip with another password', async () => {
    const answer = await ask(zip, { ...again, outputPassword: NEXT });
    same([answer.code, answer.output?.encrypted], ['DELIVERED', true]);
    await opens(answer, NEXT, FILES);
  });
  await step('packed again as a 7z with an Arabic password', async () => {
    const answer = await ask(zip, { ...again, outputPassword: ARABIC, format: 'SEVEN_ZIP' });
    same(answer.code, 'DELIVERED');
    await opens(answer, ARABIC, FILES);
  });
  await step('a zip that Windows itself opens is said to be weak', async () => {
    const answer = await ask(zip, { ...again, outputPassword: NEXT, windowsCompatible: true });
    same([answer.code, answer.output?.weakEncryption], ['DELIVERED', true]);
    await opens(answer, NEXT, FILES);
  });
  await step('a zip takes no Arabic password and says so', async () => {
    const answer = await ask(zip, { ...again, outputPassword: ARABIC });
    same([answer.code, answer.output], ['NEW_PASSWORD_UNSUPPORTED', null]);
  });
  await step('the one file of a 7z that hides its names comes back as itself', async () => {
    const id = await locked('one.7z', ONE, ['-t7z', '-mhe=on', `-p${ARABIC}`]);
    const answer = await ask(id, { action: 'EXTRACT', passwords: [ARABIC] });
    same([answer.code, answer.output?.filename], ['DELIVERED', 'خطة.txt']);
    const got = await downloadFile(user, answer.output.fileId, 'plan.txt', path.join(root, 'one'));
    same(got.bytes, Buffer.byteLength(ONE['خطة.txt']));
  });
  await step('an old ZipCrypto zip opens', async () => {
    const id = await locked('old.zip', FILES, ['-tzip', '-mem=ZipCrypto', `-p${FIRST}`]);
    same((await ask(id, { action: 'UNLOCK', passwords: [FIRST] })).code, 'UNLOCKED');
  });
  await step('the archive engine opens and locks the same zip', async () => {
    const answer = await transform(zip, '7z', { remove: FIRST, add: NEXT });
    const [result] = Array.isArray(answer) ? answer : answer.results;
    if (!result.ok) throw new Error(JSON.stringify(result));
    await opens({ output: result.outputs[0] }, NEXT, FILES);
  });
} finally {
  rmSync(root, { recursive: true, force: true });
}
console.log(failed === 0 ? 'PASS' : `FAIL ${String(failed)}`);
process.exitCode = failed === 0 ? 0 : 1;
