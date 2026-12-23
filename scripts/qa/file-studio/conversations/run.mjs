// Plays the conversations of stack-conversations.mjs through the running fstudio- stack and opens every file it gets.
//   node scripts/qa/file-studio/conversations/run.mjs --in <samples dir> --out <dir> [--only A01,B02] [--at-once 3]
// Prints one line per wrong turn and writes <out>/result.json. Exit 1 when a turn is wrong.
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

import * as lib from '../stack/lib.mjs';
import { CONVERSATIONS } from './stack-conversations.mjs';

const { bearer, call, sleep, URLS } = lib;
const args = lib.readArgs(process.argv.slice(2));
if (args.in === undefined || args.out === undefined)
  lib.fail('run.mjs --in <samples dir> --out <dir> [--only A01,B02] [--at-once 3]');
const IN = path.resolve(args.in);
const OUT = path.resolve(args.out);
mkdirSync(OUT, { recursive: true });
const only = args.only === undefined ? null : new Set(args.only.split(','));
const chosen = CONVERSATIONS.filter(({ id }) => only === null || only.has(id));
const SEVEN = process.env.SEVEN_ZIP ?? 'C:/Program Files/7-Zip/7z.exe';
const BOX = 'fstudio-conversations-check';
const SERVICES = [
  'auth-service',
  'routing-service',
  'chat-service',
  'file-service',
  'file-generation-service',
  'convert-worker',
  'fake',
];
const quiet = { encoding: 'utf8', windowsHide: true, maxBuffer: 50_000_000 };
/** A name no other tester's file has: it also ties the scripted plans to this chat. */
const run = Date.now().toString(36).slice(-4);

// ---- Users: one per lane, so nobody else's daily limit is spent -------------------------------------------------------
const psql = (db, sql) =>
  execFileSync(
    'docker',
    ['exec', 'fstudio-postgres', 'psql', '-U', 'fstudio', '-d', db, '-At', '-c', sql],
    quiet,
  ).trim();
async function user(name) {
  const env = lib.readEnv();
  const email = `${name}@fstudio.test`;
  const login = (password) =>
    call(`${URLS.auth}/auth/login`, { method: 'POST', body: { email, password } }).then(
      ({ tokens }) => ({ name, token: tokens.accessToken }),
    );
  if (psql('fs_auth', `select count(*) from users where email='${email}'`) !== '0')
    return login(env.FSTUDIO_PASSWORD);
  const headers = bearer(lib.readUsers().find(({ n }) => n === 0));
  const first = `First-${env.FSTUDIO_PASSWORD}`;
  const made = await call(`${URLS.auth}/users`, {
    method: 'POST',
    headers,
    body: { email, username: name, password: first, role: 'USER' },
  });
  const planId = psql('fs_auth', "select id from plans where slug='unlimited'");
  await call(`${URLS.auth}/admin/plans/users/${made.id}/assign`, {
    method: 'POST',
    headers,
    body: { planId, durationMonths: 12, grantReason: 'conversation tester' },
  });
  const own = await login(first);
  await call(`${URLS.auth}/users/me/password`, {
    method: 'PATCH',
    headers: bearer(own),
    body: { currentPassword: first, newPassword: env.FSTUDIO_PASSWORD },
  });
  return login(env.FSTUDIO_PASSWORD);
}

// ---- Opening what was delivered ---------------------------------------------------------------------------------------
const box = (...command) => spawnSync('docker', ['exec', BOX, ...command], quiet).stdout ?? '';
const boxPath = (file) => `/w/${path.relative(OUT, file).replaceAll('\\', '/')}`;
const seven = (...command) => spawnSync(SEVEN, command, quiet);
const opens = (file, password) => seven('t', `-p${password ?? '--none--'}`, file).status === 0;
const strip = (xml) =>
  xml.replaceAll(/<\/(?:w:p|a:p|row|si)>/gu, '\n').replaceAll(/<[^>]+>/gu, ' ');

function typeOf(file) {
  const head = readFileSync(file).subarray(0, 16).toString('hex');
  const ending = path.extname(file).slice(1).toLowerCase();
  const known = [
    ['25504446', 'pdf'],
    ['89504e47', 'png'],
    ['ffd8ff', 'jpg'],
    ['47494638', 'gif'],
    ['377abcaf', '7z'],
    ['494433', 'mp3'],
    ['fffb', 'mp3'],
    ['fff3', 'mp3'],
  ];
  const found = known.find(([magic]) => head.startsWith(magic))?.[1];
  if (found !== undefined) return found;
  if (head.startsWith('52494646')) return head.slice(16, 24) === '57454250' ? 'webp' : 'wav';
  if (head.slice(8, 16) === '66747970') return ending === 'm4a' ? 'm4a' : 'mp4';
  return ending;
}

function unpack(file, password) {
  const dir = `${file}.d`;
  rmSync(dir, { recursive: true, force: true });
  seven('x', '-y', `-p${password ?? '--none--'}`, `-o${dir}`, file);
  const all = existsSync(dir)
    ? readdirSync(dir, { recursive: true })
        .map(String)
        .filter((name) => statSync(path.join(dir, name)).isFile())
    : [];
  return { dir, all };
}

function textOf(file, type, password) {
  if (type === 'pdf')
    return box('pdftotext', '-layout', ...(password ? ['-upw', password] : []), boxPath(file), '-');
  if (['docx', 'pptx', 'xlsx'].includes(type)) {
    const { dir, all } = unpack(file);
    return all
      .filter((name) =>
        /document\.xml$|slide\d+\.xml$|sheet\d+\.xml$|sharedStrings\.xml$/u.test(name),
      )
      .map((name) => strip(readFileSync(path.join(dir, name), 'utf8')))
      .join('\n');
  }
  if (type === 'zip' || type === '7z') {
    const { dir, all } = unpack(file, password);
    return all
      .filter((name) => /\.(?:txt|csv|md)$/u.test(name))
      .map((name) => readFileSync(path.join(dir, name), 'utf8'))
      .join('\n');
  }
  return readFileSync(file, 'utf8');
}

/** Everything wrong with one delivered file, in words. */
function faultsOf(got, want, last) {
  const file = got.path;
  const type = typeOf(file);
  const faults = [];
  const must = (fine, words) => fine || faults.push(words);
  must([want.t].flat().includes(type), `is a ${type}, not ${[want.t].flat().join(' or ')}`);
  const isArchive = type === 'zip' || type === '7z';
  if (want.pw !== undefined) {
    const canOpen = (password) =>
      isArchive
        ? opens(file, password)
        : !/password/iu.test(
            spawnSync(
              'docker',
              [
                'exec',
                BOX,
                'qpdf',
                '--check',
                ...(password ? [`--password=${password}`] : []),
                boxPath(file),
              ],
              quiet,
            ).stderr ?? '',
          );
    must(canOpen(want.pw), want.pw === null ? 'is locked' : 'does not open with its password');
    if (want.locked) must(!canOpen(null), 'OPENS WITHOUT A PASSWORD');
    if (want.wrong !== undefined) must(!canOpen(want.wrong), 'opens with the OLD password');
  }
  const words =
    want.has || want.not || want.order || want.count || want.first
      ? textOf(file, type, want.pw)
      : '';
  for (const part of want.has ?? []) must(words.includes(part), `lacks "${part}"`);
  for (const part of want.not ?? []) must(!words.includes(part), `still has "${part}"`);
  if (want.order)
    must(
      want.order.every(
        (part, at) => at === 0 || words.indexOf(part) > words.indexOf(want.order[at - 1]),
      ),
      `not in the order ${want.order.join(', ')}`,
    );
  if (want.count)
    must(
      words.split(want.count[0]).length - 1 === want.count[1],
      `has ${String(words.split(want.count[0]).length - 1)} x ${want.count[0]}`,
    );
  if (want.first)
    must(
      words.trimStart().split('\n')[0].includes(want.first),
      `starts with "${words.trim().slice(0, 30)}"`,
    );
  if (want.names || want.exts) {
    const { all } = unpack(file, want.pw);
    const inside = all.map((name) => path.basename(name));
    for (const name of want.names ?? [])
      must(
        inside.some(
          (other) => other.startsWith(name.split('.')[0]) && other.endsWith(name.split('.')[1]),
        ),
        `lacks ${name} (${inside.join(', ')})`,
      );
    for (const ending of want.exts ?? [])
      must(
        inside.some((name) => name.endsWith(`.${ending}`)),
        `lacks a ${ending} (${inside.join(', ')})`,
      );
  }
  if (want.pages) {
    const pages = Number(
      box('qpdf', ...(want.pw ? [`--password=${want.pw}`] : []), '--show-npages', boxPath(file)),
    );
    must(pages === want.pages, `has ${String(pages)} pages, not ${String(want.pages)}`);
  }
  if (want.w || want.dur || want.silent) {
    const probe = JSON.parse(
      box(
        'ffprobe',
        '-v',
        'error',
        '-show_streams',
        '-show_format',
        '-of',
        'json',
        boxPath(file),
      ) || '{}',
    );
    const picture = probe.streams?.find(({ codec_type: kind }) => kind === 'video');
    if (want.w)
      must(
        picture?.width === want.w && picture?.height === want.h,
        `is ${String(picture?.width)}x${String(picture?.height)}, not ${String(want.w)}x${String(want.h)}`,
      );
    if (want.dur)
      must(
        Math.abs(Number(probe.format?.duration) - want.dur) < 0.5,
        `lasts ${String(probe.format?.duration)} s, not ${String(want.dur)}`,
      );
    if (want.silent)
      must(!probe.streams?.some(({ codec_type: kind }) => kind === 'audio'), 'still has sound');
  }
  if (want.lt)
    must(
      got.bytes < statSync(path.join(IN, want.lt)).size,
      `is ${String(got.bytes)} bytes, not smaller`,
    );
  if (want.ltLast)
    must(
      got.bytes < (last?.bytes ?? 0),
      `is ${String(got.bytes)} bytes, before ${String(last?.bytes)}: not smaller`,
    );
  return faults;
}

// ---- One chat -----------------------------------------------------------------------------------------------------------
async function rowsOf(who, threadId) {
  const page = await call(`${URLS.chat}/chat-messages/thread/${threadId}?limit=100`, {
    headers: bearer(who),
  });
  return (Array.isArray(page) ? page : (page.data ?? page.items ?? [])).toSorted((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
}

async function filesOf(who, answer, dir) {
  const { fileTransform, deliveredFileIds = [], generationId, type } = answer.metadata ?? {};
  const ids = new Map(
    (fileTransform?.results ?? []).flatMap(({ outputs = [] }) =>
      outputs.map(({ fileId, filename }) => [fileId, filename]),
    ),
  );
  for (const id of deliveredFileIds)
    if (!ids.has(id))
      ids.set(id, (await call(`${URLS.file}/files/${id}`, { headers: bearer(who) })).filename);
  const files = [];
  for (const [id, name] of ids) files.push(await lib.downloadFile(who, id, name, dir));
  let job;
  if (type === 'file_generation' && typeof generationId === 'string') {
    const made = await lib.downloadGeneration(who, generationId, dir);
    job = `${made.job.status} ${made.job.errorCode ?? ''}`.trim();
    files.push(...made.files);
  }
  return { files, job };
}

async function play(conversation, who) {
  const headers = bearer(who);
  const mark = `${conversation.id}${run}`;
  const threadId = (
    await call(`${URLS.chat}/chat-threads`, { method: 'POST', headers, body: { title: mark } })
  ).id;
  const turns = [];
  let last;
  let sent;
  for (const [at, turn] of conversation.turns.entries()) {
    const dir = path.join(OUT, conversation.id, String(at + 1));
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const fileIds = [];
    for (const name of turn.in ?? []) {
      const copy = path.join(dir, name.replace(/(\.[^.]+)$/u, `-${mark}$1`));
      copyFileSync(path.join(IN, name), copy);
      fileIds.push(await lib.upload(who, copy));
    }
    const near = conversation.turns.some((other) => other.in !== undefined) ? mark : '';
    const language = /\p{Script=Arabic}/u.test(turn.say) ? 'ar' : 'en';
    const own =
      turn.plan === undefined
        ? undefined
        : {
            intent: ['answer_only', 'ask', 'refuse', 'delete_files', 'send_file'].includes(
              turn.plan.action,
            )
              ? 'TEXT'
              : 'FILE',
            fileFormat: turn.plan.outputFormats[0] ?? null,
            confidence: 0.94,
            file: { language, ambiguity: null, refusal: null, ...turn.plan },
          };
    await call(`${URLS.fake}/__fake/turn`, {
      method: 'POST',
      body: {
        message: turn.say,
        plan: own,
        archive: turn.arc,
        near,
        ...(turn.do === 'stop' ? { slowMs: 6000 } : {}),
      },
    });
    const before = new Set((await rowsOf(who, threadId)).map(({ id }) => id));
    const beganAt = Date.now();
    if (turn.do === 'edit') {
      await call(`${URLS.chat}/chat-messages/${sent.id}/edit`, {
        method: 'POST',
        headers,
        body: { content: turn.say },
      });
    } else if (turn.do === 'regenerate') {
      const answer = (await rowsOf(who, threadId)).findLast(({ role }) => role === 'ASSISTANT');
      await call(`${URLS.chat}/chat-messages/${answer.id}/regenerate`, {
        method: 'POST',
        headers,
        body: {},
      });
    } else {
      sent = await call(`${URLS.chat}/chat-messages`, {
        method: 'POST',
        headers,
        body: {
          threadId,
          content: turn.say,
          routingMode: 'AUTO',
          ...(fileIds.length > 0 ? { fileIds } : {}),
        },
      });
    }
    if (turn.do === 'stop') {
      await sleep(turn.stopAt ?? 2500);
      await call(`${URLS.chat}/chat-messages/stream/${threadId}/cancel`, {
        method: 'POST',
        headers,
      });
    }
    let answer;
    while (answer === undefined && Date.now() - beganAt < (turn.do === 'stop' ? 25_000 : 150_000)) {
      await sleep(500);
      const rows = await rowsOf(who, threadId).catch(() => []);
      answer = rows.findLast(({ id, role }) => role === 'ASSISTANT' && !before.has(id));
    }
    if (turn.stopAfter && answer !== undefined) {
      // A Stop that arrives when nothing runs any more belongs to nobody, least of all the next message.
      await call(`${URLS.chat}/chat-messages/stream/${threadId}/cancel`, {
        method: 'POST',
        headers,
      });
    }
    const faults = [];
    if (answer === undefined) {
      if (turn.do !== 'stop') faults.push('NO ANSWER');
      turns.push({ say: turn.say, faults, reply: null });
      continue;
    }
    const { files, job } = await filesOf(who, answer, dir);
    const { expect } = turn;
    const reply = answer.content ?? '';
    if (expect.none && files.length > 0)
      faults.push(`made ${files.map(({ name }) => name).join(', ')}`);
    if (expect.chat && ['CLAW', 'ARCHIVE', 'claw', 'archive'].includes(answer.provider))
      faults.push('the platform answered, not the model');
    if (expect.re && !expect.re.test(reply)) faults.push(`the reply lacks ${String(expect.re)}`);
    if (expect.not && expect.not.test(reply)) faults.push(`the reply has ${String(expect.not)}`);
    if (expect.inside) {
      const count =
        files.length === 1 && typeOf(files[0].path) === 'zip'
          ? unpack(files[0].path).all.length
          : files.length;
      if (count !== expect.inside)
        faults.push(`${String(count)} files, not ${String(expect.inside)}`);
    }
    if (expect.files) {
      if (files.length !== expect.files.length)
        faults.push(`${String(files.length)} files, not ${String(expect.files.length)}`);
      for (const [index, want] of expect.files.entries()) {
        if (files[index] !== undefined)
          faults.push(
            ...faultsOf(files[index], want, last).map((words) => `${files[index].name} ${words}`),
          );
      }
    }
    if (files.length > 0) last = files.at(-1);
    turns.push({
      say: turn.say,
      do: turn.do,
      ms: Date.now() - beganAt,
      faults,
      reply: reply.slice(0, 400),
      by: `${answer.provider}/${answer.model}`,
      files: files.map(({ name, bytes }) => `${name} ${String(bytes)}`),
      job,
    });
  }
  return { id: conversation.id, title: conversation.title, threadId, turns };
}

/** When each service of the stack was started, or null while one of them is not ready. */
function startedAt() {
  const names = SERVICES.map((name) => `fstudio-${name}`);
  const format = '{{.Name}} {{.State.StartedAt}} {{.State.Health.Status}}';
  const shown = spawnSync('docker', ['inspect', '--format', format, ...names], quiet).stdout ?? '';
  const lines = shown.trim().split('\n');
  const isReady = lines.length === names.length && lines.every((line) => line.endsWith(' healthy'));
  return isReady ? shown.trim() : null;
}

/** Ready, and nothing restarted for a while: the services read each other again after a restart. */
async function steady() {
  let seen = startedAt();
  let since = Date.now();
  while (seen === null || Date.now() - since < 20_000) {
    await sleep(2000);
    const now = startedAt();
    if (now !== seen) [seen, since] = [now, Date.now()];
  }
  return seen;
}

/** A service that another tester reloads answers nothing for a while: try again, a minute at most per try. */
async function untilBack(work) {
  for (let again = 1; ; again += 1) {
    try {
      return await work();
    } catch (error) {
      if (again === 12) throw error;
      process.stdout.write(`waiting for the stack (${error.message.slice(0, 80)})\n`);
      await sleep(10_000);
    }
  }
}

/**
 * The stack is shared: a conversation that went wrong while somebody restarted a service says
 * nothing about the product and is played again. One that went wrong on a steady stack never is.
 */
async function playSteady(conversation, who) {
  for (let again = 0; ; again += 1) {
    const before = await steady();
    const played = await play(conversation, who).catch((error) => ({
      id: conversation.id,
      title: conversation.title,
      turns: [{ say: '-', faults: [`BROKEN CALL ${error.message.slice(0, 400)}`] }],
    }));
    const isWrong = played.turns.some(({ faults }) => faults.length > 0);
    if (!isWrong || again === 8 || startedAt() === before) return { ...played, again };
    process.stdout.write(`again ${conversation.id}: a service was restarted while it was played\n`);
  }
}

spawnSync('docker', ['rm', '-f', BOX], quiet);
execFileSync(
  'docker',
  [
    'run',
    '-d',
    '--name',
    BOX,
    '--network',
    'none',
    '--memory',
    '256m',
    '-v',
    `${OUT.replaceAll('\\', '/')}:/w:ro`,
    '--entrypoint',
    'sleep',
    'fstudio/convert-worker:stack',
    '7200',
  ],
  quiet,
);
const results = [];
try {
  const queue = [...chosen];
  const lanes = Array.from(
    { length: Math.min(Number(args['at-once'] ?? 3), queue.length) },
    async (_, lane) => {
      const who = await untilBack(() => user(`talk${String(lane + 1)}`));
      while (queue.length > 0) {
        const conversation = queue.shift();
        const played = await playSteady(conversation, who);
        results.push(played);
        const wrong = played.turns.flatMap((turn, at) =>
          turn.faults.length === 0
            ? []
            : [
                `  ${played.id}.${String(at + 1)} "${turn.say.replaceAll('\n', ' / ')}": ${turn.faults.join('; ')} | ${turn.by ?? ''} | ${(turn.reply ?? '').slice(0, 160).replaceAll('\n', ' ')}`,
              ],
        );
        process.stdout.write(
          `${wrong.length === 0 ? 'ok   ' : 'WRONG'} ${played.id} ${played.title}\n${wrong.map((line) => `${line}\n`).join('')}`,
        );
      }
    },
  );
  await Promise.all(lanes);
} finally {
  spawnSync('docker', ['rm', '-f', BOX], quiet);
}
results.sort((a, b) => a.id.localeCompare(b.id));
writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(results, null, 2));
const turns = results.flatMap((one) => one.turns);
const wrong = turns.filter(({ faults }) => faults.length > 0);
process.stdout.write(
  `${String(results.length)} conversations, ${String(turns.length)} turns, ${String(results.filter((one) => one.turns.some(({ faults }) => faults.length > 0)).length)} conversations and ${String(wrong.length)} turns wrong\n`,
);
process.exitCode = wrong.length === 0 ? 0 : 1;
