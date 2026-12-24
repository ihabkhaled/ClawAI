// Where do the made-up passwords of stack-conversations.mjs show up? Run `watch` before the conversations and `check` after.
//   node scripts/qa/file-studio/conversations/passwords-check.mjs watch
//   node scripts/qa/file-studio/conversations/passwords-check.mjs check
// `watch` tells the scripted model to look for them in every request it gets (the whole body, not a cut of it).
// `check` lists the leaks the model saw, and what holds one in the container logs and in every table of the stack's
// databases (stored messages included). It prints the number of the word, never the word. Exit 1 when one is found.
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import path from 'node:path';

import * as lib from '../stack/lib.mjs';
import { CONVERSATIONS } from './stack-conversations.mjs';

const FAKE = 'http://127.0.0.1:47080/__fake';
const SERVICES = [
  'auth-service',
  'routing-service',
  'chat-service',
  'file-service',
  'file-generation-service',
  'convert-worker',
  'fake',
];
const DATABASES = ['fs_chat', 'fs_files', 'fs_routing', 'fs_generation', 'fs_auth'];
/** Made-up passwords that are only in the sample archives, or only ever a wrong guess. */
const EXTRA = [
  'Tiger#2024',
  'Falcon#11',
  'blue moon 9',
  '4821',
  '٤٨٢١',
  'قمر77',
  'Door#55',
  'wrong123',
  'غلط1234',
];

/** A password is a value the conversations expect a file to open with, a wrong one, or a word with a `#` typed in a message. */
function passwords() {
  const found = new Set(EXTRA);
  for (const { turns } of CONVERSATIONS) {
    for (const turn of turns) {
      for (const file of turn.expect.files ?? []) {
        for (const value of [file.pw, file.wrong]) if (typeof value === 'string') found.add(value);
      }
      for (const word of turn.say.split(/\s+/u))
        if (/^[\p{L}\p{N}]+#\p{N}+$/u.test(word)) found.add(word);
    }
  }
  return [...found];
}

const run = (command, argv) =>
  spawnSync(command, argv, { encoding: 'utf8', maxBuffer: 1_000_000_000, windowsHide: true });
const WORDS = passwords();
/** A bare number is also a time or a size: only its place is worth a look, so it is counted apart. */
const isDistinct = (word) => /\D/u.test(word) && word.length >= 5;
/** How many of the words this text holds, by the number of the word. */
const holds = (text) =>
  WORDS.flatMap((word, number) =>
    text.includes(word) ? [`${String(number)}${isDistinct(word) ? '' : '(short)'}`] : [],
  );

const [step] = process.argv.slice(2);
if (step === 'watch') {
  const answer = await fetch(`${FAKE}/watch`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ words: WORDS }),
  });
  process.stdout.write(
    `watching ${String((await answer.json()).watching)} made-up passwords in every model request\n`,
  );
} else if (step === 'check') {
  let found = 0;
  const say = (line) => process.stdout.write(`${line}\n`);
  const { watching, leaks } = await (await fetch(`${FAKE}/leaks`)).json();
  const real = leaks.filter(({ word }) => isDistinct(WORDS[word]));
  say(
    `model requests: watching ${String(watching)}, ${String(leaks.length)} hit(s), ${String(real.length)} of a distinct password`,
  );
  for (const leak of leaks) {
    const isShort = !isDistinct(WORDS[leak.word]);
    say(
      `  word ${String(leak.word)}${isShort ? ' (short number)' : ''} in ${leak.path} at ${leak.at}`,
    );
    if (!isShort && leak.around !== undefined) say(`    around: ${JSON.stringify(leak.around)}`);
  }
  found += real.length;
  for (const name of SERVICES) {
    const { stdout, stderr } = run('docker', ['logs', `fstudio-${name}`]);
    const hits = `${stdout}\n${stderr}`
      .split('\n')
      .flatMap((line, at) => holds(line).map((word) => ({ at, word })));
    const distinct = hits.filter(({ word }) => !word.endsWith('(short)'));
    say(
      `log ${name}: ${String(distinct.length)} line(s) with a password, ${String(hits.length - distinct.length)} with a short number`,
    );
    for (const hit of distinct.slice(0, 5)) say(`  line ${String(hit.at)} word ${hit.word}`);
    found += distinct.length;
  }
  for (const database of DATABASES) {
    const dump = spawn(
      'docker',
      [
        'exec',
        'fstudio-postgres',
        'pg_dump',
        '-U',
        'fstudio',
        '-d',
        database,
        '--data-only',
        '--inserts',
      ],
      { windowsHide: true },
    );
    const hits = [];
    let count = 0;
    // Line by line: a database with files in it is bigger than a string can be.
    for await (const line of createInterface({ input: dump.stdout, crlfDelay: Infinity })) {
      count += 1;
      const words = holds(line);
      if (words.length > 0) {
        const table = /^INSERT INTO public\.(\S+)/u.exec(line)?.[1] ?? '?';
        // The user's own message keeps what he typed (ADR-312): the third value of a stored message is its role.
        const isTyped =
          table === 'chat_messages' && /VALUES \('[^']*', '[^']*', 'USER'/u.test(line);
        hits.push({ table: isTyped ? 'chat_messages (his own, as typed)' : table, words, isTyped });
      }
    }
    const lines = { length: count };
    const distinct = hits.filter(
      ({ words, isTyped }) => !isTyped && words.some((word) => !word.endsWith('(short)')),
    );
    const typed = hits.filter(({ isTyped }) => isTyped).length;
    say(
      `database ${database}: ${String(lines.length)} lines, ${String(distinct.length)} row(s) with a password, ${String(hits.length - distinct.length - typed)} with a short number, ${String(typed)} of his own as typed (by design)`,
    );
    const tables = new Map();
    for (const { table, words } of distinct)
      tables.set(table, [...(tables.get(table) ?? []), ...words]);
    for (const [table, words] of tables)
      say(`  table ${table}: ${String(words.length)} (words ${[...new Set(words)].join(',')})`);
    found += distinct.length;
  }
  say(`${String(found)} place(s) hold a made-up password (${path.basename(import.meta.url)})`);
  process.exitCode = found === 0 ? 0 : 1;
} else lib.fail('passwords-check.mjs watch | check');
