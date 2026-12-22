import { Logger } from '@nestjs/common';
import type { ArchiveFormat } from '../enums/archive-format.enum';
import {
  SEVEN_ZIP_EXIT_WARNING,
  SEVEN_ZIP_LISTING_BASE_BYTES,
  SEVEN_ZIP_LISTING_BYTES_PER_ENTRY,
} from '../../modules/files/constants/archive-formats.constants';
import { isStreamCodec } from './archive-format.utility';
import { parseSevenZipListing } from './archive-listing.utility';
import { listSevenZipArchive, testSevenZipEntry } from './seven-zip.utility';
import type { ArchiveEntryHeader } from '../../modules/files/types/zip-expansion.types';
import type {
  ArchiveLockProbe,
  ArchiveLockRequest,
} from '../../modules/files/types/archive-operation.types';

const logger = new Logger('ArchivePassword');

// Whether an archive is locked, and whether a password opens it, WITHOUT unpacking it. The real
// extraction (with every bomb and traversal check) only ever runs with a password proven here, so a
// wrong guess costs one listing and one entry's decompression, never a half-written expansion.

/** Whether the bytes need a password: an encrypted file list, or at least one encrypted file. */
export async function isArchiveLocked(request: ArchiveLockRequest): Promise<boolean> {
  const probe = await probeArchive(request, undefined);
  return probe.listingLocked || probe.encrypted.length > 0;
}

/**
 * True when `password` opens the archive: the list reads with it, and the smallest encrypted file
 * passes its integrity check with it. False for a gzip/bzip2/xz stream, which cannot be encrypted.
 */
export async function isArchivePasswordRight(
  request: ArchiveLockRequest,
  password: string,
): Promise<boolean> {
  const probe = await probeArchive(request, password);
  if (probe.listingLocked || !probe.readable) {
    return false;
  }
  const smallest = smallestFile(probe.encrypted);
  if (smallest === undefined) {
    // Encrypted headers only (nothing inside is encrypted): the list reading was the proof.
    return true;
  }
  const outcome = await testSevenZipEntry({
    archivePath: request.archivePath,
    format: request.format,
    entryName: smallest.name,
    password,
  });
  return outcome.exitCode !== null && outcome.exitCode <= SEVEN_ZIP_EXIT_WARNING;
}

async function probeArchive(
  request: ArchiveLockRequest,
  password: string | undefined,
): Promise<ArchiveLockProbe> {
  if (isStreamCodec(request.format)) {
    return { readable: false, listingLocked: false, encrypted: [] };
  }
  const listing = await listSevenZipArchive({
    archivePath: request.archivePath,
    format: request.format,
    password,
    maxOutputBytes:
      SEVEN_ZIP_LISTING_BASE_BYTES + request.maxEntryCount * SEVEN_ZIP_LISTING_BYTES_PER_ENTRY,
  });
  if (listing.passwordRequired) {
    return { readable: false, listingLocked: true, encrypted: [] };
  }
  const readable = listing.exitCode !== null && listing.exitCode <= SEVEN_ZIP_EXIT_WARNING;
  if (!readable) {
    // A header-encrypted archive opened with the wrong password ends here.
    logger.debug(`probeArchive: listing exit=${String(listing.exitCode)}`);
    return { readable: false, listingLocked: password !== undefined, encrypted: [] };
  }
  return {
    readable: true,
    listingLocked: false,
    encrypted: encryptedFiles(listing.text, request.format),
  };
}

// A listing that cannot be trusted is left to the extractor, which refuses it with its own reason.
function encryptedFiles(text: string, format: ArchiveFormat): ArchiveEntryHeader[] {
  try {
    return parseSevenZipListing(text, format).filter(
      (entry) => entry.encrypted && !entry.isDirectory,
    );
  } catch {
    return [];
  }
}

function smallestFile(entries: ReadonlyArray<ArchiveEntryHeader>): ArchiveEntryHeader | undefined {
  return entries.reduce<ArchiveEntryHeader | undefined>(
    (smallest, entry) => (smallest === undefined || entry.size < smallest.size ? entry : smallest),
    undefined,
  );
}
