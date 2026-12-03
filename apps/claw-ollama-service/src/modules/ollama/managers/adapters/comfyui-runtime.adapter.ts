import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Logger } from '@nestjs/common';
import { declaredHost } from '@claw/shared-utilities';
import { type AxiosInstance, createHttpClient } from '@common/utilities';
import { ComfyUIModelType } from '../../../../common/enums';
import { AppConfig } from '../../../../app/config/app.config';
import {
  COMFYUI_DEFAULT_FAMILY,
  COMFYUI_DOWNLOAD_TIMEOUT_MS,
  COMFYUI_HEALTH_TIMEOUT_MS,
  COMFYUI_PARTIAL_SUFFIX,
  COMFYUI_STALE_PARTIAL_MAX_AGE_MS,
  COMFYUI_SYSTEM_STATS_PATH,
} from '../../constants/comfyui.constants';
import { getComfyUIDownloadDescriptor } from '../../constants/comfyui-downloads.constants';
import type {
  GenerateRequest,
  GenerateResponse,
  LocalModelInfo,
  PullJobInfo,
  RuntimeAdapter,
  RuntimeHealth,
} from '../../types/ollama.types';
import type {
  ComfyUIDownloadDescriptor,
  ComfyUISystemStatsResponse,
} from '../../types/comfyui.types';
import {
  assertDescriptorIsPinned,
  assertEnoughFreeDiskSpace,
  fetchWeightsFollowingAllowedRedirects,
  streamVerifiedToFile,
  sweepStalePartialFiles,
} from '../../utilities/verified-weights-download.utility';

// One download per target file at a time. The key is the absolute target path, so every adapter
// instance in this process shares it. In-memory on purpose: the service runs ONE replica; a second
// replica would need a lock in the database or on the shared volume (ADR-261 addendum).
const pullsInFlight = new Map<string, Promise<PullJobInfo>>();

// Bridges the catalog-pull pipeline to the local ComfyUI container. ComfyUI
// itself has no model-upload API, so the adapter writes weights directly to
// the shared `comfyui-models-data` Docker volume (mounted read-write into
// this container at AppConfig.COMFYUI_MODELS_PATH). ComfyUI picks them up
// next time it scans /opt/ComfyUI/models on `/object_info` refresh — no
// container restart needed.
export class ComfyUIRuntimeAdapter implements RuntimeAdapter {
  private readonly logger = new Logger(ComfyUIRuntimeAdapter.name);

  private readonly httpClient: AxiosInstance;

  private readonly modelsPath: string;

  private readonly baseUrl: string;

  constructor() {
    const config = AppConfig.get();
    this.baseUrl = config.COMFYUI_BASE_URL;
    this.modelsPath = config.COMFYUI_MODELS_PATH;
    // COMFYUI_BASE_URL is an operator setting with a zod default, so the env
    // allowlist does NOT cover a deployment that leaves it unset. Declared from
    // the resolved config value — the documented pattern for an
    // operator-configured destination.
    this.httpClient = createHttpClient(
      {
        baseURL: this.baseUrl,
        timeout: COMFYUI_HEALTH_TIMEOUT_MS,
      },
      declaredHost(this.baseUrl),
    );
  }

  async listModels(): Promise<LocalModelInfo[]> {
    this.logger.debug(`listModels: scanning ${this.modelsPath}`);
    const subdirs = Object.values(ComfyUIModelType);
    const collected: LocalModelInfo[] = [];

    for (const subdir of subdirs) {
      const found = await this.scanModelSubdir(subdir);
      collected.push(...found);
    }

    this.logger.debug(`listModels: found ${String(collected.length)} ComfyUI weights`);
    return collected;
  }

  async pullModel(catalogKey: string): Promise<PullJobInfo> {
    this.logger.log(`pullModel: catalogKey=${catalogKey}`);

    const descriptor = this.resolveDescriptor(catalogKey);
    const targetDir = join(this.modelsPath, descriptor.modelType);
    const targetPath = join(targetDir, descriptor.filename);

    // Check and register with no await between them, so two simultaneous pulls of one file
    // cannot both start a download: the second one joins the first one's result.
    const running = pullsInFlight.get(targetPath);
    if (running !== undefined) {
      this.logger.log(`pullModel: ${descriptor.filename} is already being pulled — joining it`);
      return running;
    }
    const pull = this.installWeights(catalogKey, descriptor, targetDir, targetPath);
    pullsInFlight.set(targetPath, pull);
    try {
      return await pull;
    } finally {
      pullsInFlight.delete(targetPath);
    }
  }

  private async installWeights(
    catalogKey: string,
    descriptor: ComfyUIDownloadDescriptor,
    targetDir: string,
    targetPath: string,
  ): Promise<PullJobInfo> {
    await this.ensureComfyUiReachable();
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- `<models dir>/<registry subdirectory>`: both parts are constants of the registry, never user input
    await mkdir(targetDir, { recursive: true });
    await sweepStalePartialFiles(targetDir, descriptor.filename, COMFYUI_STALE_PARTIAL_MAX_AGE_MS);

    // Present only when it has exactly the pinned size. A file of any other size (an old
    // unverified download, a damaged file) goes back through the verified path below.
    const alreadyDownloaded = await this.fileExistsWithSize(targetPath);
    if (alreadyDownloaded === descriptor.sizeBytes) {
      this.logger.log(
        `pullModel: ${descriptor.filename} already present (${String(alreadyDownloaded)} bytes) — skipping download`,
      );
      return { status: 'success', total: alreadyDownloaded, completed: alreadyDownloaded };
    }
    if (alreadyDownloaded !== null) {
      this.logger.warn(
        `pullModel: ${descriptor.filename} is present but its size (${String(alreadyDownloaded)} bytes) is not the pinned size — downloading it again`,
      );
    }

    const writtenBytes = await this.downloadWeights(descriptor, targetPath);
    this.logger.log(
      `pullModel: wrote ${String(writtenBytes)} bytes to ${targetPath} for ${catalogKey}`,
    );
    return { status: 'success', total: writtenBytes, completed: writtenBytes };
  }

  async healthCheck(): Promise<RuntimeHealth> {
    const startedAt = Date.now();
    try {
      await this.httpClient.get<ComfyUISystemStatsResponse>(COMFYUI_SYSTEM_STATS_PATH, {
        timeout: COMFYUI_HEALTH_TIMEOUT_MS,
      });
      return {
        runtime: 'COMFYUI',
        healthy: true,
        latencyMs: Date.now() - startedAt,
      };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown ComfyUI error';
      this.logger.warn(`healthCheck: ComfyUI unreachable — ${errorMessage}`);
      return {
        runtime: 'COMFYUI',
        healthy: false,
        latencyMs: Date.now() - startedAt,
        errorMessage,
      };
    }
  }

  async generate(_request: GenerateRequest): Promise<GenerateResponse> {
    throw new Error('ComfyUI does not support text generation — use claw-image-service instead');
  }

  private resolveDescriptor(catalogKey: string): ComfyUIDownloadDescriptor {
    const [name, ...tagParts] = catalogKey.split(':');
    const tag = tagParts.join(':') || 'latest';
    if (name === undefined || name.length === 0) {
      throw new Error(`Invalid ComfyUI catalog key: ${catalogKey}`);
    }
    const descriptor = getComfyUIDownloadDescriptor(name, tag);
    if (descriptor === undefined) {
      throw new Error(
        `ComfyUI catalog entry ${catalogKey} has no download descriptor — add it to comfyui-downloads.constants.ts`,
      );
    }
    return descriptor;
  }

  private async ensureComfyUiReachable(): Promise<void> {
    const health = await this.healthCheck();
    if (!health.healthy) {
      throw new Error(`ComfyUI is not reachable at ${this.baseUrl}: ${health.errorMessage ?? ''}`);
    }
  }

  private async fileExistsWithSize(path: string): Promise<number | null> {
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- a registry path (models dir + registry filename), never user input
      const stats = await stat(path);
      return stats.isFile() && stats.size > 0 ? stats.size : null;
    } catch {
      return null;
    }
  }

  private async downloadWeights(
    descriptor: ComfyUIDownloadDescriptor,
    targetPath: string,
  ): Promise<number> {
    // Fail closed first: an entry with no verified sha256 is never fetched (ADR-261).
    assertDescriptorIsPinned(descriptor);
    await assertEnoughFreeDiskSpace(dirname(targetPath), descriptor.sizeBytes);
    this.logger.log(`downloadWeights: fetching ${descriptor.filename} → ${targetPath}`);
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
    }, COMFYUI_DOWNLOAD_TIMEOUT_MS);
    try {
      // Every hop (the pinned Hugging Face URL, then its CDN redirect) is checked against the
      // Hugging Face host rule and goes through pinnedFetch; a bounded number of hops, no retry.
      const response = await fetchWeightsFollowingAllowedRedirects(
        descriptor.url,
        controller.signal,
      );
      if (!response.ok) {
        throw new Error(
          `HuggingFace download failed for ${descriptor.filename}: HTTP ${String(response.status)} ${response.statusText}`,
        );
      }
      if (response.body === null) {
        throw new Error(`HuggingFace returned empty body for ${descriptor.filename}`);
      }
      return await this.streamToFile(response.body, targetPath, descriptor);
    } finally {
      clearTimeout(timeout);
    }
  }

  private async streamToFile(
    body: ReadableStream<Uint8Array>,
    targetPath: string,
    descriptor: ComfyUIDownloadDescriptor,
  ): Promise<number> {
    // A name of its own, so nothing else can ever open (and truncate) this file while it is written.
    const tempPath = `${targetPath}.${randomUUID()}${COMFYUI_PARTIAL_SUFFIX}`;
    // Hashed while it streams; a file that does not match is deleted and the error thrown.
    const totalBytes = await streamVerifiedToFile(body, tempPath, descriptor);
    try {
      // The stream was verified; check the file the rename will install, as it is on disk.
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- registry filename plus a random id
      const onDisk = await stat(tempPath);
      if (onDisk.size !== descriptor.sizeBytes) {
        throw new Error(
          `ComfyUI download size on disk is ${String(onDisk.size)} bytes, pinned ${String(descriptor.sizeBytes)} — file refused and removed`,
        );
      }
      // Atomic rename so partial or unverified files never look like installed weights.
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- both paths come from the registry's fixed filename
      await rename(tempPath, targetPath);
    } catch (error: unknown) {
      await rm(tempPath, { force: true });
      throw error;
    }
    return totalBytes;
  }

  private async scanModelSubdir(subdir: string): Promise<LocalModelInfo[]> {
    const dir = join(this.modelsPath, subdir);
    let entries: string[];
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- the models subdirectory of the registry, never user input
      entries = await readdir(dir);
    } catch (error: unknown) {
      this.logger.debug(`scanModelSubdir: ${dir} not present yet (${this.describeError(error)})`);
      return [];
    }

    const results: LocalModelInfo[] = [];
    for (const entry of entries) {
      if (entry.endsWith(COMFYUI_PARTIAL_SUFFIX)) {
        continue;
      }
      const fullPath = join(dir, entry);
      const sizeBytes = await this.fileExistsWithSize(fullPath);
      if (sizeBytes === null) {
        continue;
      }
      results.push({
        name: entry,
        tag: subdir,
        sizeBytes: BigInt(sizeBytes),
        family: COMFYUI_DEFAULT_FAMILY,
        parameters: null,
        quantization: null,
      });
    }
    return results;
  }

  private describeError(error: unknown): string {
    return error instanceof Error ? error.message : 'unknown error';
  }

  // Visible for testing — the model registry is per-process state and unit
  // tests need to be able to clear it between cases.
  protected getModelsPath(): string {
    return this.modelsPath;
  }
}
