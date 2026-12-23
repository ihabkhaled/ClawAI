import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AppConfig } from '../../../app/config/app.config';
import { BusinessException } from '../../../common/errors/business.exception';
import {
  resolveSafeOutputPath,
  toArchivePath,
} from '../../../common/utilities/archive-policy.utility';
import { createSevenZipArchive } from '../../../common/utilities/seven-zip.utility';
import { archiveExpansionSlots } from '../../../common/utilities/whole-file-memory-budget.utility';
import { SEVEN_ZIP_EXIT_OK } from '../constants/archive-formats.constants';
import {
  ARCHIVE_REPACK_DIR_PREFIX,
  ARCHIVE_REPACK_INPUT_DIR,
  ARCHIVE_REPACK_OUTPUT_DIR,
  ARCHIVE_STAGED_STEM,
} from '../constants/archive-operation.constants';
import { ZIP_EXPANSION_FAILED_ERROR_CODE } from '../constants/zip-expansion.constants';
import type {
  ArchiveChildFile,
  ArchivePackOptions,
  PackedArchive,
} from '../types/archive-operation.types';
import { freeName } from '../utilities/archive-staging-name.utility';

/**
 * Packs stored files, byte for byte and under their own paths, into one new ZIP or 7z (ADR-312). No
 * language model and no text decoding is anywhere near the bytes. The files are copies of rows that
 * exist only because each passed every scan when the source archive was opened.
 */
@Injectable()
export class ArchiveRepackManager {
  private readonly logger = new Logger(ArchiveRepackManager.name);

  /**
   * Builds the archive in staging, hands it to `consume`, and removes the staging directory. A caller whose `signal`
   * aborts while it waits for its turn is not packed for.
   */
  async withPackedArchive<T>(
    files: ReadonlyArray<ArchiveChildFile>,
    options: ArchivePackOptions,
    consume: (packed: PackedArchive) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    // The staging area is tmpfs, which is memory: packing takes the expansion's turns.
    return archiveExpansionSlots.run(
      1,
      async () => {
        const root = path.join(
          AppConfig.get().ZIP_TEMP_EXTRACTION_PATH,
          `${ARCHIVE_REPACK_DIR_PREFIX}${randomUUID()}`,
        );
        const inputDir = path.join(root, ARCHIVE_REPACK_INPUT_DIR);
        const outputDir = path.join(root, ARCHIVE_REPACK_OUTPUT_DIR);
        try {
          await fs.promises.mkdir(inputDir, { recursive: true });
          await fs.promises.mkdir(outputDir, { recursive: true });
          await this.stage(files, inputDir);
          const stagedPath = await this.pack(inputDir, outputDir, options);
          const { size } = await fs.promises.stat(stagedPath);
          this.logger.log(`withPackedArchive: files=${String(files.length)} bytes=${String(size)}`);
          return await consume({ stagedPath, sizeBytes: size });
        } finally {
          await fs.promises.rm(root, { recursive: true, force: true });
        }
      },
      signal,
    );
  }

  private async stage(files: ReadonlyArray<ArchiveChildFile>, inputDir: string): Promise<void> {
    const taken = new Set<string>();
    for (const file of files) {
      const relative = toArchivePath(file.archivePath ?? file.filename);
      // Refuses a path that would leave the staging directory, whatever a row says.
      const wanted = resolveSafeOutputPath(inputDir, relative);
      const target = freeName(wanted, taken);
      taken.add(target);
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      await fs.promises.copyFile(file.storagePath, target);
    }
  }

  private async pack(
    inputDir: string,
    outputDir: string,
    { kind, password, zipCrypto }: ArchivePackOptions,
  ): Promise<string> {
    const outName = `${ARCHIVE_STAGED_STEM}${kind.extension}`;
    const outcome = await createSevenZipArchive({
      sourceDir: inputDir,
      outDir: outputDir,
      outName,
      format: kind.archiveFormat,
      password,
      zipCrypto,
    });
    if (outcome.exitCode !== SEVEN_ZIP_EXIT_OK) {
      // stderr can name staging paths, never the password; only the code leaves this method.
      this.logger.error(`pack: 7-Zip exit=${String(outcome.exitCode)}`);
      throw new BusinessException(
        'The new archive could not be written',
        ZIP_EXPANSION_FAILED_ERROR_CODE,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    return path.join(outputDir, outName);
  }
}
