import JSZip from 'jszip';

import { ZIP_ENTRY_DATE } from '../constants/project-bundle.constants';
import { ProjectReason } from '../enums/project.enum';
import { ProjectError } from '../errors/project.error';
import type { ProjectTree } from '../types/project.types';

/** L3: packs the tree, reopens the archive with CRC checks and compares every byte. */
export async function packAndReopen(tree: ProjectTree): Promise<Buffer> {
  const zip = new JSZip();
  for (const [path, content] of tree) {
    zip.file(path, content, { createFolders: false, date: ZIP_ENTRY_DATE });
  }
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const reopened = await JSZip.loadAsync(bytes, { checkCRC32: true });
  if (Object.keys(reopened.files).length !== tree.size) {
    throw new ProjectError(ProjectReason.VERIFY_FAILED, { check: 'entry_count' });
  }
  for (const [path, content] of tree) {
    const entry = reopened.file(path);
    if (entry === null || !content.equals(await entry.async('nodebuffer'))) {
      throw new ProjectError(ProjectReason.VERIFY_FAILED, { check: 'entry_bytes', files: path });
    }
  }
  return bytes;
}
