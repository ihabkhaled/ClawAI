// Shared by the stack driver and the tester commands.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const STACK_DIR = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(STACK_DIR, '../../../..');
export const STATE_DIR = path.join(ROOT, '.clawai-lab', 'fstudio-stack');
export const ENV_FILE = path.join(STATE_DIR, 'stack.env');
export const USERS_FILE = path.join(STATE_DIR, 'users.json');

const local = (port) => `http://127.0.0.1:${String(port)}/api/v1`;
export const URLS = {
  auth: local(47001),
  chat: local(47002),
  routing: local(47004),
  file: local(47006),
  generation: local(47013),
  fake: 'http://127.0.0.1:47080',
};

export function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

/** `--name value`, `--flag`, and a repeated name as a list for the names in `lists`. */
export function readArgs(argv, lists = []) {
  const args = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    if (!argv[index].startsWith('--')) {
      args._.push(argv[index]);
      continue;
    }
    const name = argv[index].slice(2);
    const values = [];
    while (argv[index + 1] !== undefined && !argv[index + 1].startsWith('--')) {
      index += 1;
      values.push(argv[index]);
      if (!lists.includes(name)) break;
    }
    args[name] = lists.includes(name)
      ? [...(args[name] ?? []), ...values.flatMap((value) => value.split(',')).filter(Boolean)]
      : (values[0] ?? true);
  }
  return args;
}

export function readEnv() {
  try {
    return Object.fromEntries(
      readFileSync(ENV_FILE, 'utf8')
        .split('\n')
        .filter((line) => line.includes('='))
        .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1).trim()]),
    );
  } catch {
    return fail('The stack was never started here. Run: node scripts/qa/file-studio/stack/stack.mjs up');
  }
}

export const readUsers = () => {
  try {
    return JSON.parse(readFileSync(USERS_FILE, 'utf8'));
  } catch {
    return fail('No users yet. Run: node scripts/qa/file-studio/stack/stack.mjs seed');
  }
};

export function writeUsers(users) {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(USERS_FILE, `${JSON.stringify(users, null, 2)}\n`);
}

/** User 1 to 12, by number or by e-mail. */
export function pickUser(which = '1') {
  const users = readUsers();
  const user = users.find(({ n, email }) => String(n) === String(which) || email === which);
  return user ?? fail(`No user ${String(which)}. Users are 1 to ${String(users.length)}.`);
}

export const bearer = (user) => ({ Authorization: `Bearer ${user.token}` });
export const service = () => ({ Authorization: `Service ${readEnv().FSTUDIO_SERVICE_TOKEN}` });

/** One JSON call. A refusal is thrown with the server's own words, never swallowed. */
export async function call(url, { method = 'GET', headers = {}, body, signal, raw = false } = {}) {
  const response = await fetch(url, {
    method,
    signal,
    headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (raw && response.ok) return response;
  const text = await response.text();
  let data = text;
  try {
    data = text === '' ? null : JSON.parse(text);
  } catch {
    // A page or plain text: kept as it came.
  }
  if (!response.ok) {
    const error = new Error(`${method} ${new URL(url).pathname} answered ${String(response.status)}: ${text.slice(0, 600)}`);
    throw Object.assign(error, { status: response.status, data });
  }
  return data;
}

/** The product said no in its own words (a scan, a limit, a plan), as opposed to a broken call. */
export const refused = ({ status }) => [402, 403, 409, 413, 415, 422, 429].includes(status);

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const MIME = new Map(
  Object.entries({
    txt: 'text/plain', md: 'text/markdown', html: 'text/html', css: 'text/css', js: 'text/javascript', csv: 'text/csv',
    tsv: 'text/tab-separated-values', json: 'application/json', yaml: 'application/yaml', yml: 'application/yaml',
    xml: 'application/xml', toml: 'application/toml', sql: 'application/sql', parquet: 'application/vnd.apache.parquet',
    pdf: 'application/pdf', rtf: 'application/rtf', epub: 'application/epub+zip',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet',
    odp: 'application/vnd.oasis.opendocument.presentation', ics: 'text/calendar', vcf: 'text/vcard', vtt: 'text/vtt',
    srt: 'application/x-subrip', ipynb: 'application/x-ipynb+json', tex: 'application/x-tex', stl: 'model/stl',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml',
    heic: 'image/heic', avif: 'image/avif', tif: 'image/tiff', tiff: 'image/tiff', bmp: 'image/bmp',
    mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', opus: 'audio/opus', flac: 'audio/flac',
    mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
    zip: 'application/zip', '7z': 'application/x-7z-compressed', tar: 'application/x-tar', gz: 'application/gzip',
    tgz: 'application/gzip', rar: 'application/vnd.rar',
  }),
);
export const mimeOf = (name) => MIME.get(name.split('.').at(-1).toLowerCase()) ?? 'application/octet-stream';

/** The upload a browser makes: the user's own token, scanned and stored by file-service. Returns the file id. */
export async function upload(user, file) {
  const bytes = readFileSync(file);
  const filename = path.basename(file);
  const stored = await call(`${URLS.file}/files/upload`, {
    method: 'POST',
    headers: bearer(user),
    body: { filename, mimeType: mimeOf(filename), sizeBytes: bytes.length, content: bytes.toString('base64') },
  });
  return stored.id;
}

/** Only the last part of a name, without what Windows refuses: a server's name never picks a folder here. */
export const safeName = (name) => path.basename(name.replaceAll('\\', '/')).replaceAll(/[<>:"|?*\p{Cc}]/gu, '_') || 'file';

function freePath(dir, name) {
  mkdirSync(dir, { recursive: true });
  return path.join(dir, safeName(name));
}

export async function save(response, dir, name) {
  const target = freePath(dir, name);
  const bytes = Buffer.from(await response.arrayBuffer());
  writeFileSync(target, bytes);
  return { path: target, name, bytes: bytes.length, magic: bytes.subarray(0, 8).toString('hex') };
}

/** A stored file as its owner downloads it. */
export async function downloadFile(user, fileId, name, dir) {
  const response = await call(`${URLS.file}/files/download/${encodeURIComponent(fileId)}`, { headers: bearer(user), raw: true });
  return save(response, dir, name);
}

const DONE = new Set(['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT']);

/** Waits for a rendered file and downloads every asset of it as its owner. */
export async function downloadGeneration(user, id, dir, waitMs = 180_000) {
  const until = Date.now() + waitMs;
  const url = `${URLS.generation}/file-generations/${encodeURIComponent(id)}`;
  let job = await call(url, { headers: bearer(user) });
  while (!DONE.has(job.status) && Date.now() < until) {
    await sleep(700);
    job = await call(url, { headers: bearer(user) });
  }
  const files = [];
  if (job.status === 'COMPLETED') {
    for (const asset of job.assets ?? []) {
      const response = await call(`${url}/assets/${encodeURIComponent(asset.id)}/download`, { headers: bearer(user), raw: true });
      files.push(await save(response, dir, asset.filename ?? job.filename ?? `${id}.bin`));
    }
  }
  return { job, files };
}

export function print(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}
