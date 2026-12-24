import { link, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

import { FileFormat, type FileJobInfo } from '@claw/shared-types';

import { SEVEN_ZIP_DICTIONARY, ZIP_LOCK_NOTE } from './archive.constants';
import type { PackItem, ReadContext } from './archive.types';
import { sevenZip } from './seven-zip.utility';

/** What the reader must know to open a locked archive. A 7z needs its program anyway. */
export function lockNotes(format: FileFormat, password: string | null): { info?: FileJobInfo } {
  return password !== null && format === FileFormat.ZIP ? { info: { notes: [ZIP_LOCK_NOTE] } } : {};
}

/** A ZIP (AES-256) or 7z (names hidden too) that opens only with the password. */
export async function writeLocked(
  format: FileFormat,
  items: readonly PackItem[],
  target: string,
  options: { level: number; password: string; context: ReadContext },
): Promise<void> {
  const { level, password, context } = options;
  // The names are the engine's own portable ones, placed on disk so that none becomes an argument.
  const folder = path.join(context.stagingDir, 'locked');
  await mkdir(folder);
  for (const item of items) {
    const place = path.join(folder, item.name);
    await mkdir(path.dirname(place), { recursive: true });
    await link(item.path, place);
  }
  const kind =
    format === FileFormat.ZIP
      ? ['-tzip', '-mem=AES256']
      : ['-t7z', '-mhe=on', `-md=${SEVEN_ZIP_DICTIONARY}`];
  const args = ['a', '-p', '-y', '-bd', ...kind, `-mx=${String(level)}`, '-mmt=1', '--'];
  // Asked twice: once to set the password and once to confirm it.
  await sevenZip([...args, target, '.'], `${password}\n${password}\n`, { cwd: folder, context });
  await rm(folder, { recursive: true, force: true });
}
