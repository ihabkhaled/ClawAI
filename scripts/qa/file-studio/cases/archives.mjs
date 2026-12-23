/**
 * Archives against a real worker: pack, open, list, repack, add, remove, lock and unlock, plus
 * hostile and broken input. Every file is made here; every password is made up.
 *
 *   node scripts/qa/file-studio/run-worker-cases.mjs archives
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { crc32, deflateRawSync, gzipSync } from 'node:zlib';

import { lockedRar5, rar4, rar5, rawTar, rawZip } from './archives.fixtures.mjs';

const MB = 1_048_576;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const CSV = 'name,city\nMona,القاهرة\n';
const FAMILY = '👨‍👩‍👧‍👦 عائلة.txt';
const OLD = 'old-1';
const secretsOf = (password) => ({ secrets: { p: password } });
const lock = { type: 'password', mode: 'add', passwordRef: 'p' };
const unlock = { type: 'password', mode: 'remove', passwordRef: 'p' };
const take = (...include) => ({ type: 'entries', include });
const merge = (order) => ({ type: 'merge', ...(order && { order }) });
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const zeros = (bytes) => Buffer.alloc(bytes);

export async function run(kit) {
  const { check, expects, file, job, madeBy, root, send, textOf } = kit;
  /** /tmp is small and the worker shares it: every case makes its own files and they go with it. */
  const alone = (body) => async () => {
    try {
      return await body();
    } finally {
      for (const name of await readdir(root)) await rm(path.join(root, name), { recursive: true });
    }
  };
  const step = (name, body) => kit.step(name, alone(body));
  const refuses = (name, code, body, params) => kit.refuses(name, code, alone(body), params);
  const utf8 = { env: { ...process.env, LC_ALL: 'C.UTF-8' } };
  const tool = (name, args, options = {}) => kit.tool(name, args, { ...utf8, ...options });
  const toolText = (name, args) => tool(name, args).toString('utf8');

  /** Reads one file out of an output with a program that did not write it, where one exists. */
  function readBack(out, name, password) {
    if (out.format === '7z') {
      const secret = password === undefined ? [] : [`-p${password}`];
      return tool('7zz', ['x', '-so', '-spd', '-t7z', ...secret, '--', out.path, name]);
    }
    if (out.format !== 'zip') return tool('tar', ['-x', '-O', '-f', out.path, '--', name]);
    // The worker locks with 7-Zip and packs open ZIPs itself.
    const pattern = name.replaceAll(/[[\]*?\\]/gu, String.raw`\$&`);
    return password === undefined
      ? tool('7zz', ['x', '-so', '-spd', '-tzip', '--', out.path, name])
      : tool('bsdtar', ['-x', '-O', '--passphrase', password, '-f', out.path, '--', pattern]);
  }

  /** The job's one output holds exactly these files. archives.inspect.mjs looks at the same facts afterwards. */
  function holds(reply, files, password) {
    const entries = Object.fromEntries(
      Object.entries(files).map(([name, content]) => [name, sha(Buffer.from(content))]),
    );
    expects({ entries, ...(password !== undefined && { password }) });
    const [out] = reply.files;
    check(reply.files.length === 1, `${String(reply.files.length)} files`);
    for (const [name, content] of Object.entries(files)) {
      const got = readBack(out, name, password);
      check(got.equals(Buffer.from(content)), `${name}: other bytes (${String(got.length)})`);
    }
    if (out.format !== 'tar.gz') {
      const secret = password === undefined ? [] : [`-p${password}`];
      const text = toolText('7zz', ['l', '-slt', ...secret, out.path]);
      const count = text.split('\n').filter((line) => line.startsWith('Path = ')).length - 1;
      check(count === Object.keys(files).length, `holds ${String(count)} entries`);
    }
    return { ...out, name: `x.${out.format}` };
  }

  /** Files placed on disk under their own names, for the programs that make a source archive. */
  let folders = 0;
  async function folderOf(files) {
    folders += 1;
    const folder = path.join(root, `folder-${String(folders)}`);
    await mkdir(folder);
    for (const [name, content] of Object.entries(files)) {
      const place = path.join(folder, name);
      await mkdir(path.dirname(place), { recursive: true });
      await writeFile(place, content);
    }
    return folder;
  }
  async function sevenZip(name, files, options = []) {
    const cwd = await folderOf(files);
    return madeBy('7zz', name, (target) => [
      'a',
      '-y',
      '-bd',
      '-spf2',
      ...options,
      target,
      `${cwd}/.`,
    ]);
  }
  async function tarOf(name, files, options = []) {
    const folder = await folderOf(files);
    return madeBy('tar', name, (target) => ['-c', ...options, '-f', target, '-C', folder, '.']);
  }
  async function listOf(source, ops = [], extra = {}) {
    const reply = await job('archive', [source], 'json', ops, extra);
    return JSON.parse(await textOf(reply.files[0])).entries;
  }
  /** Changes bytes inside a finished file. */
  async function edited(source, change) {
    await writeFile(source.path, change(await readFile(source.path)));
    return source;
  }
  const renamed = (source, from, to) =>
    edited(source, (bytes) =>
      Buffer.from(bytes.toString('latin1').replaceAll(from, to.toString('latin1')), 'latin1'),
    );
  const report = () => file('تقرير المبيعات.csv', CSV);
  const picture = () => file('صورة 📷.png', PNG);

  // ---------------------------------------------------------------- create
  for (const format of ['zip', '7z', 'tar', 'tar.gz']) {
    await step(`create ${format} from Arabic, emoji and accented names`, async () => {
      const inputs = [
        await report(),
        await picture(),
        await file(FAMILY, 'love'),
        await file('Résumé – été.txt', 'oui'),
      ];
      holds(await job('archive', inputs, format), {
        'تقرير المبيعات.csv': CSV,
        'صورة 📷.png': PNG,
        [FAMILY]: 'love',
        'Résumé – été.txt': 'oui',
      });
    });
    await step(`create ${format} with an empty file inside`, async () => {
      const source = await file(
        'two.zip',
        rawZip([{ name: 'a.csv', content: CSV }, { name: 'empty.txt' }]),
      );
      holds(await job('archive', [source], format), { 'a.csv': CSV, 'empty.txt': '' });
    });
  }
  await step(
    'create zip: equal, reserved and forbidden names stay apart and portable',
    async () => {
      const inputs = [
        await file('a.txt', '1'),
        await file('A.txt', '2'),
        await file('CON.txt', '3'),
        await file('what?<x>:*.txt', '4'),
        await file('end. ', '5', 'txt'),
        await file('x\u202Egnp.txt', '6'),
      ];
      holds(await job('archive', inputs, 'zip'), {
        'a.txt': '1',
        'A (2).txt': '2',
        '_CON.txt': '3',
        'what__x___.txt': '4',
        end: '5',
        'xgnp.txt': '6',
      });
    },
  );
  await step('create zip with a 250-letter Arabic name', async () => {
    const [name, long] = [`${'ملف'.repeat(82)}.txt`, 'long'];
    const source = { ...(await file('long.txt', long)), name };
    const reply = await job('archive', [source], 'zip');
    const listing = toolText('7zz', ['l', '-slt', reply.files[0].path]);
    const packed = listing.split('\nPath = ').at(-1).split('\n')[0];
    const isWhole = !packed.includes('\uFFFD') && packed.endsWith('.txt');
    check(Buffer.byteLength(packed) <= 200 && isWhole, packed);
    holds(reply, { [packed]: long });
  });
  await step('create zip keeps an inner zip closed', async () => {
    const inner = rawZip([{ name: 'deep.txt', content: 'deep' }]);
    const inputs = [await file('inner.zip', inner), await report()];
    holds(await job('archive', inputs, 'zip'), { 'inner.zip': inner, 'تقرير المبيعات.csv': CSV });
  });
  await step('create 7z: high quality is smaller than low', async () => {
    const lines = Array.from({ length: 60_000 }, (_, at) => `${String(at % 977)} line of a log`);
    const text = await file('log.txt', lines.join('\n'));
    const sizes = [];
    for (const quality of ['low', 'high']) {
      const reply = await job('archive', [text], '7z', [{ type: 'compress', quality }]);
      sizes.push(reply.files[0].bytes);
    }
    check(sizes[1] < sizes[0], sizes.join(' vs '));
  });
  await refuses('create zip under an impossible size', 'TARGET_SIZE_UNREACHABLE', async () => {
    const noise = await file('noise.txt', randomBytes(50_000));
    return send('archive', [noise], 'zip', [{ type: 'compress', targetBytes: 1000 }]);
  });

  // ---------------------------------------------------------------- open
  const office = () =>
    sevenZip('docs.zip', {
      'عقود/عقد ١.txt': 'عقد',
      'عقود/empty.txt': '',
      'photos/🏖️.png': PNG,
      'data.csv': CSV,
      'inner.zip': rawZip([{ name: 'deep.txt', content: 'deep' }]),
    });
  await step('open zip: the listing names, sizes and positions are right', async () => {
    const entries = await listOf(await office());
    const found = Object.fromEntries(entries.map((entry) => [entry.name, entry.size]));
    check(entries.length === 5 && found['photos/🏖️.png'] === PNG.length, JSON.stringify(entries));
    check(
      entries.every((entry, at) => entry.index === at + 1 && !entry.encrypted),
      'positions',
    );
  });
  await step('open zip: one file as itself', async () => {
    const source = await office();
    const at = (await listOf(source)).find((entry) => entry.name.startsWith('photos/')).index;
    const { files } = await job('archive', [source], 'png', [take(at)]);
    check(files[0].name === '🏖️.png' && (await kit.bytesOf(files[0])).equals(PNG), files[0].name);
  });
  await step('open zip: all the texts, one of them empty', async () => {
    const reply = await job('archive', [await office()], 'txt');
    const names = reply.files.map((output) => output.name);
    check(names.join() === 'عقد ١.txt', names.join());
    check(reply.missed?.[0]?.errorParams?.empty === 1, 'the empty file went unsaid');
  });
  await step('open docx: one part of the package', async () => {
    const parts = [
      { name: '[Content_Types].xml', content: '<Types/>' },
      { name: 'word/media/image1.png', content: PNG },
    ];
    const { files } = await job('archive', [await file('a.docx', rawZip(parts))], 'png', [take(2)]);
    check((await kit.bytesOf(files[0])).equals(PNG), 'other bytes');
  });
  await step('open gz: the one log inside', async () => {
    const source = await file('server.log.gz', gzipSync('up\n'));
    const { files } = await job('archive', [source], 'txt');
    check(files[0].name === 'server.log' && (await textOf(files[0])) === 'up\n', files[0].name);
  });

  // ---------------------------------------------------------------- what other programs made
  const mixed = {
    'عربي/ملف.txt': 'سلام',
    '😀.csv': CSV,
    'photo.png': PNG,
    'big.txt': 'word '.repeat(90_000),
  };
  for (const method of ['Deflate64', 'BZip2', 'LZMA', 'PPMd']) {
    await step(`repack zip packed with ${method}`, async () => {
      const source = await sevenZip('other.zip', mixed, [`-mm=${method}`]);
      holds(await job('archive', [source], 'zip'), mixed);
    });
  }
  const bcj2 = ['-m0=BCJ2', '-m1=LZMA:d16m', '-m2=LZMA:d1m', '-m3=LZMA:d1m'];
  for (const [method, options] of [
    ['LZMA2, solid', ['-m0=LZMA2', '-ms=on']],
    ['PPMd', ['-m0=PPMd']],
    ['BZip2', ['-m0=BZip2']],
    ['BCJ2', [...bcj2, '-mb0:1', '-mb0s1:2', '-mb0s2:3']],
  ]) {
    await step(`repack 7z (${method}) to zip`, async () => {
      holds(await job('archive', [await sevenZip('other.7z', mixed, options)], 'zip'), mixed);
    });
  }
  const deep = { [`${'folder/'.repeat(30)}end.txt`]: 'far', 'عربي/ملف.txt': 'سلام' };
  const byTar = { v7: { 'a.txt': 'old', 'b.csv': CSV }, ustar: mixed, gnu: deep, pax: deep };
  for (const [type, files] of Object.entries(byTar)) {
    await step(`repack tar.gz (${type}) to 7z`, async () => {
      const source = await tarOf('other.tar.gz', files, ['-z', `--format=${type}`]);
      holds(await job('archive', [source], '7z'), files);
    });
  }
  await step('repack a sparse tar: the right bytes or an honest no', async () => {
    const content = Buffer.concat([zeros(300_000), Buffer.from('end')]);
    const folder = await folderOf({ 'disk.txt': content });
    tool('cp', ['--sparse=always', 'disk.txt', 'holes.txt'], { cwd: folder });
    const options = (target) => ['-c', '-S', '-f', target, '-C', folder, 'holes.txt'];
    const reply = await send('archive', [madeBy('tar', 's.tar', options)], 'zip');
    const honest = ['UNSUPPORTED_SOURCE', 'SOURCE_CORRUPT', 'SOURCE_MISSING'];
    const ok = reply.ok
      ? readBack(reply.files[0], 'holes.txt').equals(content)
      : honest.includes(reply.errorCode);
    check(ok, `delivered other bytes: ${JSON.stringify(reply)}`);
  });
  await step('repack tar with a link: the file is kept, the link counted', async () => {
    const folder = await folderOf({ 'real.txt': 'real' });
    await symlink('/etc/passwd', path.join(folder, 'link.txt'));
    const source = madeBy('tar', 'l.tar', (target) => ['-c', '-f', target, '-C', folder, '.']);
    const reply = await job('archive', [source], 'zip');
    check(reply.missed?.[0]?.errorParams?.links === 1, JSON.stringify(reply.missed));
    holds(reply, { 'real.txt': 'real' });
  });
  const iconv = kit.load('iconv-lite');
  for (const [encoding, name] of [
    ['cp866', 'Документ проект.txt'],
    ['shift_jis', 'データ表.txt'],
    ['cp437', 'Château pâtée.txt'],
  ]) {
    await step(`repack zip with ${encoding} names and Windows folders`, async () => {
      const entries = [
        { name: iconv.encode(name, encoding), content: encoding },
        { name: String.raw`dir\in.txt`, content: 'w' },
      ];
      const source = await file('old.zip', rawZip(entries));
      holds(await job('archive', [source], 'zip'), { [name]: encoding, 'dir/in.txt': 'w' });
    });
  }
  await step('repack keeps a name a Mac wrote with separate accents', async () => {
    const name = 'Résumé.txt'.normalize('NFD');
    const source = await file('mac.zip', rawZip([{ name, content: 'nfd', flags: 0x800 }]));
    holds(await job('archive', [source], 'tar'), { [name]: 'nfd' });
  });

  // ---------------------------------------------------------------- add, remove, merge
  await step('add a file to a 7z', async () => {
    const inputs = [await sevenZip('base.7z', { 'one.txt': '1' }), await report()];
    const files = { 'one.txt': '1', 'تقرير المبيعات.csv': CSV };
    holds(await job('archive', inputs, '7z', [merge()]), files);
  });
  await step('remove a file from a zip', async () => {
    const names = ['أ.txt', 'ب.txt', 'ج.txt'];
    const zip = rawZip(names.map((name) => ({ name, content: name, flags: 0x800 })));
    const reply = await job('archive', [await file('three.zip', zip)], 'zip', [take(1, 3)]);
    holds(reply, { 'أ.txt': 'أ.txt', 'ج.txt': 'ج.txt' });
  });
  await step('merge zip, tar.gz and 7z with equal names, in the asked order', async () => {
    const inputs = [
      await file('1.zip', rawZip([{ name: 'a.txt', content: 'zip' }])),
      await tarOf('2.tar.gz', { 'a.txt': 'tar' }, ['-z']),
      await sevenZip('3.7z', { 'a.txt': '7z' }),
    ];
    const reply = await job('archive', inputs, 'zip', [merge([3, 1, 2])]);
    holds(reply, { 'a.txt': '7z', 'a (2).txt': 'zip', 'a (3).txt': 'tar' });
  });
  await refuses('remove: a position that is not there', 'SOURCE_MISSING', async () =>
    send('archive', [await office()], 'zip', [take(1, 99)]),
  );

  // ---------------------------------------------------------------- passwords
  await step('lock zip: opens with the password only', async () => {
    const word = 'p ss "x" $1 -y';
    const inputs = [await report(), await file('é.txt', 'accent')];
    const reply = await job('archive', inputs, 'zip', [lock], secretsOf(word));
    const out = holds(reply, { 'تقرير المبيعات.csv': CSV, 'é.txt': 'accent' }, word);
    check(toolText('7zz', ['l', '-slt', '-pno', out.path]).includes('AES-256'), 'weak cipher');
    const none = await send('archive', [out], 'csv');
    check(none.errorCode === 'PASSWORD_REQUIRED', JSON.stringify(none));
    const wrong = await send('archive', [out], 'csv', [unlock], secretsOf('nope'));
    check(wrong.errorCode === 'WRONG_PASSWORD', JSON.stringify(wrong));
    const right = await job('archive', [out], 'csv', [unlock], secretsOf(word));
    check((await textOf(right.files[0])) === CSV, 'other bytes');
  });
  await step('lock 7z with an Arabic password: the names are hidden too', async () => {
    const word = 'كلمة سر 🔑';
    const reply = await job('archive', [await report()], '7z', [lock], secretsOf(word));
    const out = holds(reply, { 'تقرير المبيعات.csv': CSV }, word);
    const none = await send('archive', [out], 'zip');
    check(none.errorCode === 'PASSWORD_REQUIRED', JSON.stringify(none));
    const wrong = await send('archive', [out], 'zip', [unlock], secretsOf('x'));
    check(wrong.errorCode === 'WRONG_PASSWORD', JSON.stringify(wrong));
  });
  await step('change the password of a 7z', async () => {
    const source = await sevenZip('old.7z', { 'ملف.txt': 'سر' }, [`-p${OLD}`, '-mhe=on']);
    const ops = [
      { ...unlock, passwordRef: 'o' },
      { ...lock, passwordRef: 'n' },
    ];
    const reply = await job('archive', [source], '7z', ops, { secrets: { o: OLD, n: 'new-2' } });
    holds(reply, { 'ملف.txt': 'سر' }, 'new-2');
  });
  await step('unlock a 7z that shows its names', async () => {
    const source = await sevenZip('names.7z', mixed, [`-p${OLD}`]);
    const none = await send('archive', [source], 'zip');
    check(none.errorCode === 'PASSWORD_REQUIRED', JSON.stringify(none));
    holds(await job('archive', [source], 'zip', [unlock], secretsOf(OLD)), mixed);
  });
  await step('unlock an old-style (ZipCrypto) zip', async () => {
    const source = await sevenZip('zc.zip', mixed, [`-p${OLD}`, '-mem=ZipCrypto']);
    holds(await job('archive', [source], '7z', [unlock], secretsOf(OLD)), mixed);
    const wrong = await send('archive', [source], '7z', [unlock], secretsOf('old-2'));
    check(wrong.errorCode === 'WRONG_PASSWORD', JSON.stringify(wrong));
  });
  await step('unlock a zip whose files carry old Russian names', async () => {
    const name = 'Договор проект.txt';
    const raw = iconv.encode(name, 'cp866');
    const plain = 'x'.repeat(raw.length);
    const files = { [plain]: 'cp866 locked' };
    const source = await sevenZip('ru.zip', files, [`-p${OLD}`, '-mem=ZipCrypto']);
    await renamed(source, plain, raw);
    const reply = await job('archive', [source], 'zip', [unlock], secretsOf(OLD));
    holds(reply, { [name]: 'cp866 locked' });
  });
  await step('unlock a zip with two files of one name', async () => {
    const files = { 'one.txt': 'first', 'two.txt': 'second' };
    const source = await sevenZip('twice.zip', files, [`-p${OLD}`, '-mem=ZipCrypto']);
    await renamed(source, 'two.txt', Buffer.from('one.txt'));
    const reply = await job('archive', [source], 'zip', [unlock], secretsOf(OLD));
    holds(reply, { 'one.txt': 'first', 'one (2).txt': 'second' });
  });
  await step(
    'zip with open and locked files: the open ones, and a word about the rest',
    async () => {
      const source = await sevenZip('half.zip', { 'open.txt': 'open' });
      const cwd = await folderOf({ 'shut.txt': 'shut' });
      tool('7zz', ['a', '-y', '-bd', `-p${OLD}`, source.path, '.'], { cwd });
      const part = await job('archive', [source], 'tar');
      check(part.missed?.[0]?.errorParams?.encrypted === 1, JSON.stringify(part.missed));
      holds(part, { 'open.txt': 'open' });
      const all = await job('archive', [source], 'tar', [unlock], secretsOf(OLD));
      holds(all, { 'open.txt': 'open', 'shut.txt': 'shut' });
    },
  );
  await step('unlock: a link inside a locked zip leads nowhere', async () => {
    const cwd = await folderOf({ 'real.txt': 'real' });
    await symlink('/etc', path.join(cwd, 'dir'));
    const options = (target) => ['a', '-snl', `-p${OLD}`, target, `${cwd}/.`];
    const source = madeBy('7zz', 'links.zip', options);
    const reply = await job('archive', [source], 'zip', [unlock], secretsOf(OLD));
    check(reply.missed?.[0]?.errorParams?.links === 1, JSON.stringify(reply.missed));
    holds(reply, { 'real.txt': 'real' });
  });
  await step('unlock: a file "inside" a link is only ever its own bytes', async () => {
    const cwd = await folderOf({ 'dirx/passwd': 'mine' });
    await symlink('/etc', path.join(cwd, 'dir2'));
    const options = (target) => ['a', '-snl', `-p${OLD}`, '-mem=ZipCrypto', target, `${cwd}/.`];
    const source = madeBy('7zz', 'through.zip', options);
    await renamed(source, 'dirx', Buffer.from('dir2'));
    const reply = await job('archive', [source], 'txt', [unlock, take(1, 2)], secretsOf(OLD)).catch(
      () => send('archive', [source], 'tar', [unlock], secretsOf(OLD)),
    );
    for (const out of reply.files) {
      check(!(await kit.bytesOf(out)).includes('root:'), "the worker's own file came out");
    }
  });
  await step('add a file to a locked zip and keep it locked', async () => {
    const source = await sevenZip('base.zip', { 'one.txt': '1' }, [`-p${OLD}`, '-mem=AES256']);
    const ops = [merge(), unlock, lock];
    const reply = await job('archive', [source, await report()], 'zip', ops, secretsOf(OLD));
    holds(reply, { 'one.txt': '1', 'تقرير المبيعات.csv': CSV }, OLD);
  });
  await refuses(
    'lock zip with an Arabic password',
    'PASSWORD_REQUIRED',
    async () => send('archive', [await report()], 'zip', [lock], secretsOf('سر')),
    { reason: 'NEW_PASSWORD_UNSUPPORTED' },
  );
  await refuses('lock tar.gz: it cannot carry a password', 'UNSUPPORTED_FORMAT', async () =>
    send('archive', [await report()], 'tar.gz', [lock], secretsOf('p')),
  );
  await refuses('lock without a password', 'PASSWORD_REQUIRED', async () =>
    send('archive', [await report()], 'zip', [lock]),
  );

  // ---------------------------------------------------------------- RAR: open only
  const rarFiles = { 'مستند.txt': 'رار', 'pics/📷.png': PNG };
  const rarEntries = Object.entries(rarFiles).map(([name, content]) => ({ name, content }));
  const rar = () => file('x.rar', rar5(rarEntries));
  await step('rar 5 opens: listing, one file, all to zip', async () => {
    const source = await rar();
    const names = (await listOf(source)).map((entry) => entry.name);
    check(names.join() === Object.keys(rarFiles).join(), names.join());
    const { files } = await job('archive', [source], 'png', [take(2)]);
    check((await kit.bytesOf(files[0])).equals(PNG), 'other bytes');
    holds(await job('archive', [source], 'zip'), rarFiles);
  });
  await step('rar 4 opens to 7z', async () => {
    const entries = [
      { name: 'notes.txt', content: 'old rar' },
      { name: String.raw`dir\a.csv`, content: CSV },
    ];
    const source = await file('4.rar', rar4(entries));
    holds(await job('archive', [source], '7z'), { 'notes.txt': 'old rar', 'dir/a.csv': CSV });
  });
  await refuses('rar is never made', 'UNSUPPORTED_FORMAT', async () =>
    send('archive', [await report()], 'rar'),
  );
  await refuses('rar 5 with a hidden list asks for a password', 'PASSWORD_REQUIRED', async () =>
    send('archive', [await file('l.rar', lockedRar5())], 'zip'),
  );
  await refuses('rar 4 with a locked file asks for a password', 'PASSWORD_REQUIRED', async () => {
    const entries = [{ name: 'a.txt', content: 'x'.repeat(16), flags: 4 }];
    return send('archive', [await file('l4.rar', rar4(entries))], 'zip');
  });
  await step('rar 5 with one locked file and a link: the rest, and a word about both', async () => {
    const entries = [
      { name: 'shut.txt', content: 'x'.repeat(16), locked: true },
      { name: 'link', link: '/etc/passwd' },
      { name: 'open.txt', content: 'open' },
    ];
    const reply = await job('archive', [await file('half.rar', rar5(entries))], 'zip');
    const said = reply.missed?.[0]?.errorParams;
    check(said?.encrypted === 1 && said.links === 1, JSON.stringify(reply.missed));
    holds(reply, { 'open.txt': 'open' });
  });
  await step('rar 5 that stores equal files once: every one has its bytes', async () => {
    const entries = [
      { name: 'أ.csv', content: CSV },
      { name: 'copies/ب.csv', copyOf: 'أ.csv' },
    ];
    const source = await file('once.rar', rar5(entries));
    holds(await job('archive', [source], 'zip'), { 'أ.csv': CSV, 'copies/ب.csv': CSV });
    const { files } = await job('archive', [source], 'csv', [take(2)]);
    check((await textOf(files[0])) === CSV, 'other bytes');
  });
  for (const [version, make] of Object.entries({ 4: rar4, 5: rar5 })) {
    await refuses(`rar ${version} with changed bytes`, 'SOURCE_CORRUPT', async () => {
      const entries = [{ name: 'a.txt', content: 'changed', crc: crc32('original') }];
      return send('archive', [await file('bad.rar', make(entries))], 'zip');
    });
    await refuses(`rar ${version}: one part of several`, 'UNSUPPORTED_SOURCE', async () => {
      const entries = [{ name: 'a.txt', content: 'first half', goesOn: true }];
      return send('archive', [await file('p.part1.rar', make(entries))], 'zip');
    });
  }
  await refuses('rar switched off by the admin', 'UNSUPPORTED_SOURCE', async () =>
    send('archive', [await rar()], 'zip', [], {
      settings: { 'convert.archive.rarOpenEnabled': false },
    }),
  );

  // ---------------------------------------------------------------- hostile names
  for (const name of [
    '../../etc/cron.d/x',
    '/etc/passwd',
    String.raw`C:\Windows\x.dll`,
    'a/../../b',
  ]) {
    const entries = [
      { name: 'ok.txt', content: 'ok' },
      { name, content: 'x' },
    ];
    for (const [format, make] of Object.entries({ zip: rawZip, tar: rawTar, rar: rar5 })) {
      await refuses(`traversal in ${format}: ${name}`, 'REFUSED_UNSAFE', async () =>
        send('archive', [await file(`t.${format}`, make(entries))], 'zip'),
      );
    }
  }
  /** A 7z whose one entry got another name; the checksums of its list are made right again. */
  async function patched7z(name, options = []) {
    const plain = 'q'.repeat(name.length);
    const wide = (text) => Buffer.from(text, 'utf16le');
    const source = await sevenZip('t.7z', { [plain]: 'x' }, ['-mhc=off', ...options]);
    await renamed(source, wide(plain).toString('latin1'), wide(name));
    return edited(source, (bytes) => {
      const at = 32 + Number(bytes.readBigUInt64LE(12));
      const size = Number(bytes.readBigUInt64LE(20));
      bytes.writeUInt32LE(crc32(bytes.subarray(at, at + size)), 28);
      bytes.writeUInt32LE(crc32(bytes.subarray(12, 32)), 8);
      return bytes;
    });
  }
  for (const name of ['../../etc/x', '/etc/passwd']) {
    await refuses(`traversal in 7z: ${name}`, 'REFUSED_UNSAFE', async () =>
      send('archive', [await patched7z(name)], 'zip'),
    );
    await refuses(`traversal in a locked 7z: ${name}`, 'REFUSED_UNSAFE', async () =>
      send('archive', [await patched7z(name, [`-p${OLD}`])], 'zip', [unlock], secretsOf(OLD)),
    );
  }

  // ---------------------------------------------------------------- bombs and limits
  const packed = (name, bytes, declared = bytes) => ({
    name,
    content: deflateRawSync(zeros(bytes)),
    crc: crc32(zeros(bytes)),
    declared,
    method: 8,
  });
  const ratio = { limit: 'compressionRatio', max: 1000 };
  await refuses(
    'bomb: 40 MB of zeros in a zip',
    'LIMIT_EXCEEDED',
    async () => send('archive', [await file('b.zip', rawZip([packed('b.txt', 40 * MB)]))], 'zip'),
    ratio,
  );
  await refuses('bomb: a zip that hides its real size', 'SOURCE_CORRUPT', async () => {
    const zip = rawZip([packed('b.txt', 90 * MB, 100)]);
    return send('archive', [await file('lie.zip', zip)], 'zip');
  });
  // The old lock has no other sign of a wrong password than bytes that do not fit.
  await refuses('bomb: a locked zip that hides its real size', 'WRONG_PASSWORD', async () => {
    const files = { 'b.txt': zeros(90 * MB) };
    const source = await sevenZip('lie.zip', files, [`-p${OLD}`, '-mem=ZipCrypto']);
    await edited(source, (bytes) => {
      // The size sits 22 bytes into the local header and 24 into the central one.
      bytes.writeUInt32LE(100, 22);
      bytes.writeUInt32LE(100, bytes.lastIndexOf(Buffer.from('504b0102', 'hex')) + 24);
      return bytes;
    });
    return send('archive', [source], 'zip', [unlock], secretsOf(OLD));
  });
  await refuses(
    'bomb: 90 MB in a gz',
    'LIMIT_EXCEEDED',
    async () => send('archive', [await file('b.gz', gzipSync(zeros(90 * MB)))], 'txt'),
    { limit: 'unpackedBytes', max: 50 * MB },
  );
  await refuses(
    'bomb: 90 MB of zeros in a 7z',
    'LIMIT_EXCEEDED',
    async () => send('archive', [await sevenZip('b.7z', { 'b.txt': zeros(90 * MB) })], 'zip'),
    ratio,
  );
  await refuses(
    'bomb: 90 MB in a 7z, a hundredth of it real',
    'LIMIT_EXCEEDED',
    async () => {
      const files = { 'b.txt': Buffer.concat([randomBytes(MB), zeros(89 * MB)]) };
      return send('archive', [await sevenZip('b.7z', files)], 'zip');
    },
    { limit: 'unpackedBytes', max: 50 * MB },
  );
  await refuses(
    'bomb: 90 MB of zeros in a locked 7z',
    'LIMIT_EXCEEDED',
    async () => {
      const source = await sevenZip('b.7z', { 'b.txt': zeros(90 * MB) }, [`-p${OLD}`]);
      return send('archive', [source], 'zip', [unlock], secretsOf(OLD));
    },
    ratio,
  );
  await refuses('bomb: sixty files of 2 MB', 'LIMIT_EXCEEDED', async () => {
    const one = packed('', 2 * MB);
    const zip = rawZip(
      Array.from({ length: 60 }, (_, at) => ({ ...one, name: `${String(at)}.txt` })),
    );
    return send('archive', [await file('many.zip', zip)], 'zip');
  });
  await step('a bomb inside a zip stays closed', async () => {
    const inner = gzipSync(zeros(90 * MB));
    const source = await file('outer.zip', rawZip([{ name: 'inner.gz', content: inner }]));
    holds(await job('archive', [source], 'tar.gz'), { 'inner.gz': inner });
  });
  const many = (count) =>
    rawZip(
      Array.from({ length: count }, (_, at) => ({
        name: `${String(at)}.txt`,
        content: String(at),
      })),
    );
  await step('limit: exactly 1000 entries pass', async () => {
    const reply = await job('archive', [await file('1000.zip', many(1000))], '7z');
    check(toolText('7zz', ['l', reply.files[0].path]).includes('1000 files'), 'count');
  });
  await step('limit: 1000 entries, locked and opened again', async () => {
    const source = await file('1000.zip', many(1000));
    const reply = await job('archive', [source], 'zip', [lock], secretsOf(OLD));
    const again = { ...reply.files[0], name: 'x.zip' };
    const back = await job('archive', [again], 'tar', [unlock], secretsOf(OLD));
    const names = toolText('tar', ['-tf', back.files[0].path]).trim().split('\n');
    check(names.length === 1000, `count ${String(names.length)}`);
  });
  await refuses(
    'limit: 1001 entries',
    'LIMIT_EXCEEDED',
    async () => send('archive', [await file('1001.zip', many(1001))], 'json'),
    { limit: 'entries', got: 1001, max: 1000 },
  );
  await refuses(
    'limit: 21 files at once out of an archive',
    'LIMIT_EXCEEDED',
    async () => send('archive', [await file('21.zip', many(21))], 'txt'),
    { limit: 'outputFiles', got: 21, max: 20 },
  );
  await refuses(
    'limit: 51 MB of input',
    'LIMIT_EXCEEDED',
    async () => send('archive', [await file('big.txt', zeros(51 * MB))], 'zip'),
    { limit: 'inputBytes', max: 50 * MB },
  );
  const noise = randomBytes(45 * MB);
  for (const format of ['zip', '7z', 'tar', 'tar.gz']) {
    await step(`limit: 45 MB that do not shrink, to ${format}`, async () => {
      const source = await file('noise.txt', noise);
      holds(await job('archive', [source], format), { 'noise.txt': noise });
    });
  }
  await step('limit: 45 MB locked in a 7z', async () => {
    const source = await file('noise.txt', noise);
    const reply = await job('archive', [source], '7z', [lock], secretsOf(OLD));
    holds(reply, { 'noise.txt': noise }, OLD);
  });
  await refuses('time: a job past its second', 'TIMEOUT', async () => {
    const source = await file('slow.txt', noise);
    return send('archive', [source], '7z', [{ type: 'compress', quality: 'high' }], {
      settings: { 'convert.timeoutMs': 1000 },
    });
  });
  await refuses('archives switched off by the admin', 'ENGINE_UNAVAILABLE', async () =>
    send('archive', [await report()], 'zip', [], {
      settings: { 'convert.archive.enabled': false },
    }),
  );
  await refuses('tar switched off by the admin', 'UNSUPPORTED_FORMAT', async () =>
    send('archive', [await report()], 'tar', [], {
      settings: { 'convert.archive.tarOutputEnabled': false },
    }),
  );

  // ---------------------------------------------------------------- broken
  const cut = (format, make, keep, ops = [], extra = {}) =>
    refuses(`cut ${ops.length > 0 ? 'locked ' : ''}${format}`, 'SOURCE_CORRUPT', async () => {
      const bytes = await kit.bytesOf(await make());
      const source = await file(`cut.${format}`, bytes.subarray(0, keep(bytes.length)));
      return send('archive', [source], 'zip', ops, extra);
    });
  const most = (length) => Math.floor(length * 0.6);
  await cut('zip', office, most);
  await cut('7z', () => sevenZip('w.7z', mixed), most);
  await cut('rar', rar, most);
  await cut(
    'tar.gz',
    () => tarOf('w.tar.gz', mixed, ['-z']),
    (length) => length - 60,
  );
  const shut = () => sevenZip('w.7z', mixed, [`-p${OLD}`]);
  await cut('7z', shut, (length) => length - 40, [unlock], secretsOf(OLD));
  await refuses('a 7z with one flipped byte', 'SOURCE_CORRUPT', async () => {
    const source = await sevenZip('flip.7z', { 'noise.txt': randomBytes(5000) });
    await edited(source, (bytes) => {
      bytes[2000] ^= 0xff;
      return bytes;
    });
    return send('archive', [source], 'zip');
  });
  await refuses('a text called zip', 'SOURCE_CORRUPT', async () =>
    send('archive', [await file('fake.zip', 'hello')], 'zip'),
  );
  await refuses('a zip with nothing in it', 'SOURCE_MISSING', async () =>
    send('archive', [await file('void.zip', rawZip([]))], '7z'),
  );
  await refuses('songs wanted, none inside', 'SOURCE_MISSING', async () =>
    send('archive', [await rar()], 'mp3'),
  );
}
