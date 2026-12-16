// Shared helpers: paths, corpus, QA account login (credentials stay in memory, never printed or written).
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(HERE, '../../..');
export const LAB = resolve(REPO, '.clawai-lab/stt-accuracy');
export const AUDIO_DIR = resolve(LAB, 'audio');
export const RESULTS_DIR = resolve(LAB, 'results');
export const REAL_DIR = resolve(LAB, 'real');
export const ACCOUNTS_FILE = resolve(REPO, '.clawai-lab/qa-accounts/accounts.txt');
export const DEFAULT_BASE = 'https://claw-ai.co/api/v1';

export const ensureDir = (dir) => mkdirSync(dir, { recursive: true });
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function arg(name, fallback) {
  const hit = process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  return hit.includes('=') ? hit.slice(name.length + 3) : true;
}

export function loadCorpus() {
  return JSON.parse(readFileSync(resolve(HERE, 'corpus.json'), 'utf8')).items;
}

/** Pick `perLanguage` items per corpus group (first N), optionally only some groups ("ar-msa,fr" or "ar"). */
export function selectItems(items, perLanguage, only) {
  const wanted = only ? String(only).split(',') : null;
  const seen = new Map();
  return items.filter((it) => {
    const group = it.id.replace(/-\d+$/, '');
    if (wanted && !wanted.some((w) => group === w || it.language === w)) return false;
    const n = seen.get(group) ?? 0;
    seen.set(group, n + 1);
    return perLanguage ? n < perLanguage : true;
  });
}

/** Line 4 of the git-ignored accounts file is the Admin: `kind | plan | email | password`. */
export function readAdminAccount() {
  const lines = readFileSync(ACCOUNTS_FILE, 'utf8').split(/\r?\n/);
  const line = lines[3] ?? '';
  const parts = line.split('|').map((p) => p.trim());
  if (!/^admin/i.test(parts[0] ?? '') || !parts[2] || !parts[3]) {
    throw new Error('accounts.txt line 4 is not an Admin line (kind | plan | email | password)');
  }
  return { email: parts[2], password: parts[3] };
}

export async function call(base, token, method, path, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

export async function login(base) {
  const { email, password } = readAdminAccount();
  const res = await call(base, null, 'POST', '/auth/login', { email, password });
  const token = res.data?.tokens?.accessToken;
  if (!token) throw new Error(`login refused: HTTP ${res.status}`); // never echo the body or the account
  return token;
}

export const errorCode = (data) => data?.code ?? data?.error?.code ?? data?.errorCode ?? '';

export const MIME_BY_EXT = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
};

/** A program found on absolute PATH entries only: never one planted in the folder the script runs from. */
export function findExecutable(name, env = process.env, platform = process.platform) {
  const file = platform === 'win32' ? `${name}.exe` : name;
  const folders = String(env.PATH ?? env.Path ?? '')
    .split(delimiter)
    .filter(isAbsolute);
  return folders.map((folder) => join(folder, file)).find((path) => existsSync(path)) ?? null;
}
