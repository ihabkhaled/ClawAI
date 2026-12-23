import * as fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { type Readable, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Logger } from '@nestjs/common';
import { AppConfig } from '../../app/config/app.config';
import { OUTSIDE_STORAGE_ROOT_MESSAGE } from '../constants/file-storage.constants';
import { STORED_NAME_TAIL_MAX_CHARS } from '../../modules/files/constants/ooxml.constants';
import { type StoredFileStream } from '../types/stored-file.types';

const logger = new Logger('FileStorageUtility');

/**
 * The on-disk name for an upload: clock, a random id, then the (sanitised) file name's tail. The clock alone
 * collided when two uploads shared a millisecond and a sanitised name, and the second overwrote the first while
 * both rows pointed at one file. The id makes every stored name unique; the name part is only for humans.
 */
export function uniqueStoredName(safeName: string, prefix = ''): string {
  return `${prefix}${String(Date.now())}-${randomUUID()}-${safeName.slice(-STORED_NAME_TAIL_MAX_CHARS)}`;
}

function sanitizeFilename(filename: string): string {
  // A name is never logged here or below: a delivered link names its file after a path that can be a secret.
  const basename = path.basename(filename);
  const sanitized = basename.replaceAll(/[^a-zA-Z0-9._-]/g, '_');
  return sanitized;
}

function ensureWithinStorageRoot(resolvedPath: string, storageRoot: string): void {
  logger.debug(`ensureWithinStorageRoot: checking path safety`);
  const normalizedRoot = path.resolve(storageRoot);
  const normalizedPath = path.resolve(resolvedPath);
  if (!normalizedPath.startsWith(normalizedRoot + path.sep) && normalizedPath !== normalizedRoot) {
    logger.error('ensureWithinStorageRoot: path traversal detected');
    throw new Error(OUTSIDE_STORAGE_ROOT_MESSAGE);
  }
  logger.debug('ensureWithinStorageRoot: path is safe');
}

export function saveFile(filename: string, content: Buffer): string {
  logger.log(`saveFile: saving ${String(content.length)} bytes`);
  const config = AppConfig.get();
  const safeFilename = sanitizeFilename(filename);
  const storagePath = path.join(config.FILE_STORAGE_PATH, safeFilename);

  ensureWithinStorageRoot(storagePath, config.FILE_STORAGE_PATH);

  const dir = path.dirname(storagePath);
  if (!fs.existsSync(dir)) {
    logger.debug('saveFile: creating the storage directory');
    fs.mkdirSync(dir, { recursive: true });
  }

  logger.debug('saveFile: writing file to disk');
  fs.writeFileSync(storagePath, content);
  logger.log('saveFile: file saved successfully');
  return storagePath;
}

/**
 * `saveFile` without blocking the event loop: the upload path writes whole files of up to 50 MB,
 * and a synchronous write held every other request (the Files list among them) for its length.
 */
export async function writeStoredFile(filename: string, content: Buffer): Promise<string> {
  const config = AppConfig.get();
  const storagePath = path.join(config.FILE_STORAGE_PATH, sanitizeFilename(filename));
  ensureWithinStorageRoot(storagePath, config.FILE_STORAGE_PATH);
  await fs.promises.mkdir(path.dirname(storagePath), { recursive: true });
  await fs.promises.writeFile(storagePath, content);
  logger.log(`writeStoredFile: saved ${String(content.length)} bytes`);
  return storagePath;
}

/** Copies a file the service itself built in staging into storage, without reading it into memory. */
export async function copyIntoStorage(filename: string, sourcePath: string): Promise<string> {
  const config = AppConfig.get();
  const storagePath = path.join(config.FILE_STORAGE_PATH, sanitizeFilename(filename));
  ensureWithinStorageRoot(storagePath, config.FILE_STORAGE_PATH);
  await fs.promises.mkdir(path.dirname(storagePath), { recursive: true });
  await fs.promises.copyFile(sourcePath, storagePath);
  return storagePath;
}

/** `readFile` without blocking the event loop, for the extraction path. */
export async function readStoredFile(storagePath: string): Promise<Buffer> {
  ensureWithinStorageRoot(storagePath, AppConfig.get().FILE_STORAGE_PATH);
  return fs.promises.readFile(storagePath);
}

/** A copy of a stored file made by the filesystem: its bytes never enter this process. */
export async function copyStoredFile(storagePath: string, destination: string): Promise<void> {
  ensureWithinStorageRoot(storagePath, AppConfig.get().FILE_STORAGE_PATH);
  await fs.promises.copyFile(storagePath, destination);
}

export function deleteFile(storagePath: string): void {
  logger.log('deleteFile: deleting a stored file');
  const config = AppConfig.get();
  ensureWithinStorageRoot(storagePath, config.FILE_STORAGE_PATH);

  if (fs.existsSync(storagePath)) {
    logger.debug('deleteFile: file exists, unlinking');
    fs.unlinkSync(storagePath);
    logger.log('deleteFile: file deleted successfully');
  } else {
    logger.debug('deleteFile: file does not exist, skipping');
  }
}

/** Where a stored file is, for a reader that opens it itself. Never outside the storage folder. */
export function storedFilePath(storagePath: string): string {
  ensureWithinStorageRoot(storagePath, AppConfig.get().FILE_STORAGE_PATH);
  return storagePath;
}

/** A download as a stream: the file is never held whole in memory or read in one blocking call. */
export async function openStoredFile(storagePath: string): Promise<StoredFileStream> {
  const config = AppConfig.get();
  ensureWithinStorageRoot(storagePath, config.FILE_STORAGE_PATH);
  const { size } = await fs.promises.stat(storagePath);
  return { stream: fs.createReadStream(storagePath), sizeBytes: size };
}

/** A reader who leaves mid-download is logged, not a failed request: the headers are already sent. */
export async function sendStoredFile(stream: Readable, target: Writable): Promise<void> {
  try {
    await pipeline(stream, target);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'unknown error';
    logger.warn(`sendStoredFile: download not completed — ${message}`);
  }
}

/** One extracted archive entry, read from the temporary staging directory and nowhere else. */
export function readStagedEntry(entryPath: string): Buffer {
  ensureWithinStorageRoot(entryPath, AppConfig.get().ZIP_TEMP_EXTRACTION_PATH);
  return fs.readFileSync(entryPath);
}

/** A file this service staged in a private temporary folder; the path is never a user's. */
export async function readStagedFile(stagedPath: string): Promise<Buffer> {
  ensureWithinStorageRoot(stagedPath, tmpdir());
  return fs.promises.readFile(stagedPath);
}

/** Writes a new file in such a folder. It never replaces one that is there. */
export async function writeStagedFile(stagedPath: string, content: Buffer): Promise<void> {
  ensureWithinStorageRoot(stagedPath, tmpdir());
  await fs.promises.writeFile(stagedPath, content, { mode: 0o600, flag: 'wx' });
}

export function readFile(storagePath: string): Buffer {
  logger.log('readFile: reading a stored file');
  const config = AppConfig.get();
  ensureWithinStorageRoot(storagePath, config.FILE_STORAGE_PATH);

  logger.debug('readFile: reading file from disk');
  const content = fs.readFileSync(storagePath);
  logger.log(`readFile: read ${String(content.length)} bytes`);
  return content;
}

function storageRecordPath(directory: string, name: string): string {
  const root = AppConfig.get().FILE_STORAGE_PATH;
  const recordPath = path.resolve(root, directory, name);
  ensureWithinStorageRoot(recordPath, root);
  return recordPath;
}

/** A small record on the storage volume. Flushed, then renamed: a crash leaves all of it or none. */
export function writeStorageRecord(directory: string, name: string, text: string): void {
  const target = storageRecordPath(directory, name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(`${target}.tmp`, text, { flush: true, mode: 0o600 });
  fs.renameSync(`${target}.tmp`, target);
}

/** The finished records of one directory; an unfinished `.tmp` is not one. */
export function listStorageRecords(directory: string): string[] {
  const root = storageRecordPath(directory, '.');
  return fs.existsSync(root) ? fs.readdirSync(root).filter((name) => name.endsWith('.json')) : [];
}

export function readStorageRecord(directory: string, name: string): string {
  return fs.readFileSync(storageRecordPath(directory, name), 'utf8');
}

export function removeStorageRecord(directory: string, name: string): void {
  fs.rmSync(storageRecordPath(directory, name), { force: true });
}
