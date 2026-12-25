// What came out of the container is data written by a hostile program: the tar is read in memory (nothing is
// unpacked, so a link can point nowhere), and only allowed plain files reach the patch.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob } from 'node:path';

import { WRITE_DENY, WRITE_SCOPE } from './heal-config.mjs';
import { findGit, gitEnvironment } from './heal-git.mjs';

const BLOCK = 512;
// invariant(security): a repair is read by a person; a larger file is not one
const PATCH_FILE_MAX_BYTES = 1_000_000;
// Windows opens a device for these names, whatever the extension, and drops a trailing dot or space.
const UNWRITABLE = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)|[. ]$/iu;
// Written by building and testing: never part of a change, never in the patch.
const OUTPUTS = /^(?:node_modules|dist|coverage|test-results)(?:\/|$)/u;

const text = (buffer) => buffer.toString('utf8').replace(/\0[\s\S]*$/u, '');
const paxPath = (body) => /(?:^|\n)\d+ path=([^\n]*)\n/u.exec(body.toString('utf8'))?.[1];

/** `path -> { type: 'file' | 'other', data }` of a tar, without its first folder. */
export function readTar(tar) {
  const entries = new Map();
  let longName = null;
  for (let offset = 0; offset + BLOCK <= tar.length;) {
    const header = tar.subarray(offset, offset + BLOCK);
    if (header[0] === 0) break;
    const size = Number.parseInt(text(header.subarray(124, 136)).trim() || '0', 8);
    if (!Number.isInteger(size) || size < 0) throw new Error('the tar is damaged');
    const type = String.fromCharCode(header[156] || 48);
    const body = tar.subarray(offset + BLOCK, offset + BLOCK + size);
    offset += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
    if (type === 'g') continue;
    if (type === 'x') {
      longName = paxPath(body) ?? longName;
      continue;
    }
    if (type === 'L') {
      longName = text(body);
      continue;
    }
    const prefix = text(header.subarray(345, 500));
    const own = text(header.subarray(0, 100));
    const name = longName ?? (prefix === '' ? own : `${prefix}/${own}`);
    longName = null;
    const path = name.replace(/^\.\//u, '').split('/').slice(1).join('/').replace(/\/$/u, '');
    if (path === '' || type === '5') continue;
    const link = `${type}:${text(header.subarray(157, 257))}`;
    entries.set(
      path,
      type === '0' || type === '7'
        ? { type: 'file', data: body }
        : { type: 'other', data: Buffer.from(link) },
    );
  }
  return entries;
}

const safeName = (path) =>
  !/[\p{Cc}\\:"]/u.test(path) &&
  path
    .split('/')
    .every(
      (part) =>
        part !== '' && !part.startsWith('.') && part !== 'node_modules' && !UNWRITABLE.test(part),
    );

export const insideScope = (path) =>
  safeName(path) &&
  WRITE_SCOPE.some((glob) => matchesGlob(path, glob)) &&
  !WRITE_DENY.some((glob) => matchesGlob(path.toLowerCase(), glob));

/** What differs, split into what may be offered and what is refused (links, hooks, protected names). */
export function compare(before, after) {
  const paths = [...new Set([...before.keys(), ...after.keys()])].sort();
  const allowed = [];
  const refused = [];
  for (const path of paths) {
    const [old, now] = [before.get(path), after.get(path)];
    if (OUTPUTS.test(path)) continue;
    if (
      old !== undefined &&
      now !== undefined &&
      old.type === now.type &&
      old.data.equals(now.data)
    )
      continue;
    const plain = old?.type !== 'other' && now?.type !== 'other';
    const readable = (now?.data.length ?? 0) <= PATCH_FILE_MAX_BYTES;
    (plain && readable && insideScope(path) ? allowed : refused).push(path);
  }
  return { allowed, refused };
}

/** A patch of exactly `paths`, made by the host's git from plain copies in a folder of its own. */
export function makePatch(before, after, paths) {
  const folder = mkdtempSync(join(tmpdir(), 'heal-patch-'));
  try {
    for (const [side, files] of [
      ['a', before],
      ['b', after],
    ]) {
      mkdirSync(join(folder, side));
      for (const path of paths) {
        const file = files.get(path);
        if (file === undefined) continue;
        mkdirSync(dirname(join(folder, side, path)), { recursive: true });
        writeFileSync(join(folder, side, path), file.data);
      }
    }
    const git = findGit(folder);
    const run = spawnSync(
      git,
      [
        '-c',
        'core.autocrlf=false',
        'diff',
        '--no-index',
        '--no-ext-diff',
        '--no-textconv',
        '--binary',
        '--no-renames',
        '--no-prefix',
        'a',
        'b',
      ],
      {
        cwd: folder,
        env: { ...gitEnvironment(process.env), GIT_CEILING_DIRECTORIES: tmpdir() },
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true,
      },
    );
    // 1 means "they differ".
    if (run.status !== 0 && run.status !== 1) throw new Error('git diff failed');
    return run.stdout;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
