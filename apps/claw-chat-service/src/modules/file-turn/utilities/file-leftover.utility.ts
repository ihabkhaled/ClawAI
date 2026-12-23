import type { FileLibraryClient } from '../clients/file-library.client';

/**
 * Removes files made only on the way to another: a copy without the password the user asked for must
 * not stay among their files. False when one may still be there.
 */
export async function removeLeftovers(
  library: Pick<FileLibraryClient, 'preview' | 'confirm'>,
  userId: string,
  fileIds: readonly string[],
): Promise<boolean> {
  if (fileIds.length === 0) {
    return true;
  }
  const asked = await library.preview(userId, { fileIds: [...new Set(fileIds)] });
  if (!asked.ok || asked.data.status !== 'NEEDS_CONFIRM') {
    return asked.ok && asked.data.status === 'NOT_FOUND';
  }
  const removed = await library.confirm(userId, asked.data.confirmationToken);
  return removed.ok && removed.data.failed.length === 0;
}
