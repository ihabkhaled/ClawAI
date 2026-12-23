import path from 'node:path';

import { CONTENT_TYPES_PART, ROOT_RELS_PART } from '../constants/office-edit.constants';
import type { OfficePackage, Relationship } from '../types/office-edit.types';
import { elements, readPart, writePart } from './xml.utility';

export function relationshipsPartOf(part: string): string {
  return path.posix.join(path.posix.dirname(part), '_rels', `${path.posix.basename(part)}.rels`);
}

function resolveTarget(source: string, target: string): string {
  return target.startsWith('/')
    ? target.slice(1)
    : path.posix.join(path.posix.dirname(source), target);
}

/** The internal relationships of a part; `source` is '' for the package root. */
export function relationshipsOf(pack: OfficePackage, source: string): Relationship[] {
  const name = source === '' ? ROOT_RELS_PART : relationshipsPartOf(source);
  if (!pack.has(name)) {
    return [];
  }
  return elements(readPart(pack, name), 'Relationship')
    .filter((node) => node.getAttribute('TargetMode') !== 'External')
    .map((node) => ({
      id: node.getAttribute('Id') ?? '',
      type: node.getAttribute('Type') ?? '',
      part: resolveTarget(source, (node.getAttribute('Target') ?? '').split('#')[0] ?? ''),
    }));
}

/** Deletes every part nothing points to any more, so removed content really leaves the file. */
export function dropUnreachableParts(pack: OfficePackage): void {
  const reached = new Set<string>([CONTENT_TYPES_PART, ROOT_RELS_PART]);
  const queue: string[] = [''];
  for (let source = queue.pop(); source !== undefined; source = queue.pop()) {
    for (const { part } of relationshipsOf(pack, source)) {
      if (!reached.has(part) && pack.has(part)) {
        reached.add(part);
        reached.add(relationshipsPartOf(part));
        queue.push(part);
      }
    }
  }
  for (const name of [...pack.keys()]) {
    if (!reached.has(name)) {
      pack.delete(name);
    }
  }
  const types = readPart(pack, CONTENT_TYPES_PART);
  for (const override of elements(types, 'Override')) {
    if (!pack.has((override.getAttribute('PartName') ?? '').replace(/^\//u, ''))) {
      override.parentNode?.removeChild(override);
    }
  }
  writePart(pack, CONTENT_TYPES_PART, types);
}
