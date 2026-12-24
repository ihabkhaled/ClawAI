import { FileErrorCode } from '@claw/shared-types';

import {
  CONTROL_OR_BIDI,
  DRIVE,
  FORBIDDEN,
  MAX_NAME_BYTES,
  MAX_SEGMENT_BYTES,
  RESERVED,
} from './archive.constants';
import { ArchiveError } from './archive.error';

/**
 * A `..` segment, an absolute or drive path, a NUL or a path longer than any system opens refuses the
 * whole archive: no honest archive has one. `notes..final.txt` is an ordinary name.
 */
export function assertSafeEntryName(raw: string): string {
  const name = raw.replaceAll('\\', '/');
  const unsafe =
    Buffer.byteLength(name) > MAX_NAME_BYTES ||
    name.includes('\0') ||
    name.startsWith('/') ||
    DRIVE.test(name) ||
    name.split('/').includes('..');
  if (unsafe) {
    throw new ArchiveError(FileErrorCode.REFUSED_UNSAFE);
  }
  return name;
}

function clip(segment: string): string {
  if (Buffer.byteLength(segment) <= MAX_SEGMENT_BYTES) {
    return segment;
  }
  const dot = segment.lastIndexOf('.');
  const extension = dot > 0 && segment.length - dot <= 16 ? segment.slice(dot) : '';
  const stem = [...segment.slice(0, segment.length - extension.length)].slice(0, MAX_SEGMENT_BYTES);
  while (Buffer.byteLength(stem.join('') + extension) > MAX_SEGMENT_BYTES) {
    stem.pop();
  }
  return stem.join('') + extension;
}

function trimEnd(segment: string): string {
  let end = segment.length;
  while (end > 0 && (segment[end - 1] === '.' || segment[end - 1] === ' ')) {
    end -= 1;
  }
  return segment.slice(0, end);
}

function cleanSegment(segment: string): string {
  const cleaned = trimEnd(clip(segment.replaceAll(CONTROL_OR_BIDI, '').replaceAll(FORBIDDEN, '_')));
  if (cleaned === '') {
    return '_';
  }
  return RESERVED.test(cleaned) ? `_${cleaned}` : cleaned;
}

/** A relative path that unpacks safely on Windows, macOS and Linux. */
export function portableEntryName(name: string): string {
  const parts = name.split('/').filter((part) => part !== '' && part !== '.');
  return parts.length === 0 ? '_' : parts.map(cleanSegment).join('/');
}

function numbered(name: string, count: number): string {
  const slash = name.lastIndexOf('/') + 1;
  const dot = name.lastIndexOf('.');
  const cut = dot > slash ? dot : name.length;
  return `${name.slice(0, cut)} (${String(count)})${name.slice(cut)}`;
}

/**
 * Makes names unique ignoring case, so nothing overwrites anything when unpacked. A place is the number
 * of its folder and its own name there: with the whole path, one deep name would cost its length squared.
 */
export function uniqueNames(names: readonly string[]): string[] {
  const files = new Set<string>();
  const folders = new Map<string, number>();
  const next = new Map<string, number>();
  const placeOf = (folder: number, name: string): string =>
    `${String(folder)}/${name.toLowerCase()}`;
  return names.map((original) => {
    const parts = portableEntryName(original).split('/');
    const wanted = parts.pop() ?? '';
    let folder = 0;
    const path = parts.map((part) => {
      let name = part;
      // A folder may not carry the name of a file already placed.
      while (files.has(placeOf(folder, name))) {
        name = `${name}_`;
      }
      const place = placeOf(folder, name);
      folder = folders.get(place) ?? folders.size + 1;
      folders.set(place, folder);
      return name;
    });
    const isTaken = (name: string): boolean =>
      files.has(placeOf(folder, name)) || folders.has(placeOf(folder, name));
    const key = placeOf(folder, wanted);
    let candidate = wanted;
    let count = next.get(key) ?? 1;
    while (isTaken(candidate)) {
      count += 1;
      candidate = numbered(wanted, count);
    }
    next.set(key, count);
    files.add(placeOf(folder, candidate));
    return [...path, candidate].join('/');
  });
}
