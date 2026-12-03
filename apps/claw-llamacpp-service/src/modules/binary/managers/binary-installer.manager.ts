import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import {
  computeSha256,
  detectPlatform,
  downloadPinnedArchive,
  extractArchive,
  getDiskSpace,
  isPinnedSha256,
} from '../../../common/utilities';
import { AppConfig } from '../../../app/config/app.config';
import { BinaryInstallErrorCode } from '../../../common/enums';
import { BinaryInstallError } from '../../../common/errors';
import { BinaryReleaseRepository } from '../repositories/binary-release.repository';
import {
  BINARY_ARCHIVE_MAX_BYTES,
  BINARY_DOWNLOAD_ALLOWED_HOSTS,
  BINARY_DOWNLOAD_HEADERS_TIMEOUT_MS,
  BINARY_DOWNLOAD_MAX_REDIRECTS,
  BINARY_DOWNLOAD_TIMEOUT_MS,
  BINARY_RELEASES,
  BINARY_REQUIRED_FREE_BYTES,
  PINNED_LLAMACPP_VERSION,
} from '../constants/binary-releases.constants';
import { type BinaryInstallResult, type ResolvedBinaryRelease } from '../types/binary.types';

@Injectable()
export class BinaryInstallerManager {
  private readonly logger = new Logger(BinaryInstallerManager.name);

  // One install at a time: the boot install and a forced update (POST /runtime/update) share the running promise,
  // so two downloads never extract into the same install directory.
  private inFlight: Promise<BinaryInstallResult | null> | null = null;

  constructor(private readonly releaseRepo: BinaryReleaseRepository) {}

  async ensureInstalled(): Promise<BinaryInstallResult | null> {
    if (this.inFlight) {
      this.logger.log('ensureInstalled: an install is already running, sharing it');
      return this.inFlight;
    }
    const run = this.runEnsureInstalled().finally(() => {
      if (this.inFlight === run) {
        this.inFlight = null;
      }
    });
    this.inFlight = run;
    return run;
  }

  /**
   * The active install, only if it was installed through the verified path: same tag AND the stored archive digest equals
   * the pinned one. A row from before ADR-263 (digest '') is not an install we can vouch for, so it reports null.
   */
  async findVerifiedActive(): Promise<BinaryInstallResult | null> {
    const platform = await detectPlatform();
    const release = this.resolveRelease(platform.key);
    if (!release) {
      return null;
    }
    const existing = await this.releaseRepo.findActive(platform.key);
    if (!existing || !this.isVerifiedInstall(existing, release)) {
      return null;
    }
    return {
      binaryPath: existing.binaryPath,
      version: existing.version,
      platform: existing.platform,
    };
  }

  private async runEnsureInstalled(): Promise<BinaryInstallResult | null> {
    this.logger.debug('ensureInstalled: starting');
    const platform = await detectPlatform();
    const release = this.resolveRelease(platform.key);
    if (!release) {
      this.logger.warn(`ensureInstalled: no release available for platform=${platform.key}`);
      return null;
    }

    const existing = await this.releaseRepo.findActive(platform.key);
    if (existing && this.isVerifiedInstall(existing, release)) {
      const onDisk = await this.binaryExists(existing.binaryPath);
      if (onDisk) {
        this.logger.log(
          `ensureInstalled: already installed v${existing.version} at ${existing.binaryPath}`,
        );
        return {
          binaryPath: existing.binaryPath,
          version: existing.version,
          platform: existing.platform,
        };
      }
      this.logger.warn(`ensureInstalled: DB record present but binary missing on disk`);
    } else if (existing) {
      this.logger.warn(
        `ensureInstalled: recorded install v${existing.version} was not verified against the pinned digest, installing again through the verified path`,
      );
    }

    return this.install(platform.key, release);
  }

  // Reuse needs the same tag and a stored digest equal to the pinned one (case-insensitive). The pinned hash must itself be
  // valid, otherwise an empty stored digest would "equal" an empty pin.
  private isVerifiedInstall(
    existing: { version: string; archiveSha256: string },
    release: ResolvedBinaryRelease,
  ): boolean {
    return (
      existing.version === release.tag &&
      isPinnedSha256(release.archiveSha256) &&
      existing.archiveSha256.toLowerCase() === release.archiveSha256.toLowerCase()
    );
  }

  // Only the pinned release is ever installed (ADR-263). The old "latest release" lookup could not succeed:
  // releases/latest of ggml-org/llama.cpp answers v1.1.0 with a single nightly-tag.txt (every bNNNN build is a
  // pre-release), so no asset matched and it always fell back here. LLAMACPP_FORCE_PINNED_BINARY is kept in the
  // config schema (installers still write it) but changes nothing: the behaviour it asked for is the only one.
  private resolveRelease(platformKey: string): ResolvedBinaryRelease | null {
    const pinned = Object.entries(BINARY_RELEASES).find(([k]) => k === platformKey)?.[1];
    if (!pinned) {
      return null;
    }
    this.logger.log(`resolveRelease: using pinned v${PINNED_LLAMACPP_VERSION} for ${platformKey}`);
    return {
      tag: PINNED_LLAMACPP_VERSION,
      archiveUrl: pinned.archiveUrl,
      archiveSha256: pinned.archiveSha256,
      assetName: path.basename(pinned.archiveUrl),
      binaryName: pinned.binaryName,
    };
  }

  private async install(
    platformKey: string,
    release: ResolvedBinaryRelease,
  ): Promise<BinaryInstallResult> {
    const expectedSha256 = this.assertPinnedHash(release.archiveSha256, platformKey);
    const config = AppConfig.get();
    const dataPath = config.LLAMACPP_DATA_PATH;
    const binDir = path.join(dataPath, 'bin');

    await fs.promises.mkdir(binDir, { recursive: true });
    await this.assertDiskSpace(binDir);

    // Unique per install: the download goes to its own temp dir and the archive is extracted into its own staging
    // dir inside bin/ (same volume, so the final rename is atomic). Nothing is ever extracted into a directory that
    // already holds files, so a failed or partial extract cannot leave a binary that a later search would pick up.
    const installId = randomUUID();
    const tempDir = path.join(dataPath, 'tmp', `binary-${installId}`);
    const stagingDir = path.join(binDir, `.staging-${installId}`);
    const installDir = path.join(binDir, `${release.tag}-${platformKey}`);
    const archivePath = path.join(tempDir, release.assetName);
    await fs.promises.mkdir(tempDir, { recursive: true });

    try {
      await this.downloadArchive(release.archiveUrl, archivePath);
      await this.verifyArchive(archivePath, expectedSha256);
      await fs.promises.mkdir(stagingDir, { recursive: true });
      await extractArchive(archivePath, stagingDir);
      const stagedBinaryPath = await this.locateBinary(stagingDir, release.binaryName);
      if (process.platform !== 'win32') {
        await fs.promises.chmod(stagedBinaryPath, 0o755).catch(() => {});
      }
      const relativeBinaryPath = path.relative(stagingDir, stagedBinaryPath);
      // The install directory keeps the binary next to the shared libraries of its archive. It is replaced whole.
      await fs.promises.rm(installDir, { recursive: true, force: true });
      await fs.promises.rename(stagingDir, installDir);
      const resolvedBinaryPath = path.join(installDir, relativeBinaryPath);
      await this.releaseRepo.upsertActive({
        version: release.tag,
        platform: platformKey,
        archiveUrl: release.archiveUrl,
        archiveSha256: expectedSha256,
        binaryPath: resolvedBinaryPath,
      });
      this.logger.log(`install: ${platformKey} v${release.tag} installed at ${resolvedBinaryPath}`);
      return { binaryPath: resolvedBinaryPath, version: release.tag, platform: platformKey };
    } finally {
      await fs.promises.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
      await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  private async binaryExists(binaryPath: string): Promise<boolean> {
    try {
      const stat = await fs.promises.stat(binaryPath);
      return stat.isFile() && stat.size > 0;
    } catch {
      return false;
    }
  }

  private async assertDiskSpace(targetPath: string): Promise<void> {
    const space = await getDiskSpace(targetPath);
    if (space.freeBytes > 0n && space.freeBytes < BINARY_REQUIRED_FREE_BYTES) {
      this.logger.error(
        `assertDiskSpace: insufficient (${space.freeBytes} < ${BINARY_REQUIRED_FREE_BYTES})`,
      );
      throw new Error('Insufficient disk space for binary install');
    }
  }

  private async downloadArchive(url: string, destPath: string): Promise<void> {
    this.logger.log(`downloadArchive: ${url} -> ${destPath}`);
    await downloadPinnedArchive(url, destPath, {
      allowedHosts: BINARY_DOWNLOAD_ALLOWED_HOSTS,
      maxRedirects: BINARY_DOWNLOAD_MAX_REDIRECTS,
      maxBytes: BINARY_ARCHIVE_MAX_BYTES,
      headersTimeoutMs: BINARY_DOWNLOAD_HEADERS_TIMEOUT_MS,
      bodyTimeoutMs: BINARY_DOWNLOAD_TIMEOUT_MS,
    });
  }

  // A binary that is extracted, made executable and spawned must match a pinned digest. A missing, zero or
  // malformed one is a refusal, never a skip: the install stops before anything is downloaded.
  private assertPinnedHash(archiveSha256: string, platformKey: string): string {
    if (!isPinnedSha256(archiveSha256)) {
      this.logger.error(`assertPinnedHash: no valid SHA-256 pinned for ${platformKey}, refusing`);
      throw new BinaryInstallError(
        `No valid SHA-256 is pinned for ${platformKey}; refusing to install an unverified binary`,
        BinaryInstallErrorCode.ARCHIVE_HASH_INVALID,
      );
    }
    return archiveSha256.toLowerCase();
  }

  private async verifyArchive(archivePath: string, expectedSha256: string): Promise<void> {
    const actual = (await computeSha256(archivePath)).toLowerCase();
    if (actual !== expectedSha256) {
      this.logger.error(`verifyArchive: mismatch, expected=${expectedSha256} actual=${actual}`);
      throw new BinaryInstallError(
        'Binary archive SHA-256 mismatch',
        BinaryInstallErrorCode.ARCHIVE_HASH_MISMATCH,
      );
    }
  }

  // Searches only the fresh staging directory of this install, so a file left in bin/ by an earlier install cannot match.
  private async locateBinary(stagingDir: string, binaryName: string): Promise<string> {
    const direct = path.join(stagingDir, binaryName);
    if (await this.binaryExists(direct)) {
      return direct;
    }
    const found = await this.searchBinaryRecursive(stagingDir, binaryName, 3);
    if (!found) {
      throw new Error(`locateBinary: ${binaryName} not found in the extracted archive`);
    }
    return found;
  }

  private async searchBinaryRecursive(
    dir: string,
    binaryName: string,
    depth: number,
  ): Promise<string | null> {
    if (depth < 0) {
      return null;
    }
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return null;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isFile() && entry.name === binaryName) {
        return full;
      }
      if (entry.isDirectory()) {
        const nested = await this.searchBinaryRecursive(full, binaryName, depth - 1);
        if (nested) {
          return nested;
        }
      }
    }
    return null;
  }
}
