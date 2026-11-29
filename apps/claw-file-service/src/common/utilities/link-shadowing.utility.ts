import { randomInt } from 'node:crypto';
import {
  ARCHIVE_PATH_SEPARATOR_CODE,
  LINK_PATH_HASH_BASE_MAX,
  LINK_PATH_HASH_BASE_MIN,
  LINK_PATH_HASH_MODULUS,
} from '../constants/link-path-hash.constants';
import type { LinkPathIndex } from '../types/link-path-index.types';

function extendHash(hash: number, code: number, base: number): number {
  return (hash * base + code) % LINK_PATH_HASH_MODULUS;
}

function hashOf(text: string, base: number): number {
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = extendHash(hash, text.charCodeAt(index), base);
  }
  return hash;
}

/** The archive's (normalized) link paths, ready for `findShadowingLink`. */
export function buildLinkPathIndex(linkPaths: ReadonlySet<string>): LinkPathIndex {
  const base = randomInt(LINK_PATH_HASH_BASE_MIN, LINK_PATH_HASH_BASE_MAX);
  const byHash = new Map<number, string[]>();
  for (const linkPath of linkPaths) {
    const hash = hashOf(linkPath, base);
    const bucket = byHash.get(hash);
    if (bucket === undefined) {
      byHash.set(hash, [linkPath]);
    } else {
      bucket.push(linkPath);
    }
  }
  return { base, byHash };
}

function isLinkPath(
  entryPath: string,
  length: number,
  hash: number,
  index: LinkPathIndex,
): boolean {
  return (index.byHash.get(hash) ?? []).some(
    (linkPath) => linkPath.length === length && entryPath.startsWith(linkPath),
  );
}

/**
 * The longest link path that is `entryPath` or one of its ancestors (`a/b/c`, then `a/b`, then
 * `a`), or undefined: the same answer as building every ancestor and asking the set in turn, in
 * one pass. The hash of each ancestor is the running hash where its `/` starts, so no ancestor
 * string is built until a hit is confirmed.
 */
export function findShadowingLink(entryPath: string, index: LinkPathIndex): string | undefined {
  const ancestorLengths: number[] = [];
  const ancestorHashes: number[] = [];
  let hash = 0;
  for (let position = 0; position < entryPath.length; position += 1) {
    const code = entryPath.charCodeAt(position);
    if (code === ARCHIVE_PATH_SEPARATOR_CODE) {
      ancestorLengths.push(position);
      ancestorHashes.push(hash);
    }
    hash = extendHash(hash, code, index.base);
  }
  if (isLinkPath(entryPath, entryPath.length, hash, index)) {
    return entryPath;
  }
  for (let at = ancestorLengths.length - 1; at >= 0; at -= 1) {
    const length = ancestorLengths.at(at) ?? 0;
    if (isLinkPath(entryPath, length, ancestorHashes.at(at) ?? 0, index)) {
      return entryPath.slice(0, length);
    }
  }
  return undefined;
}
