import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  HighlightAspect,
  HighlightErrorCode,
  HighlightPauseReason,
  Locale,
} from '@claw/shared-types';
import { type Mock, vi } from 'vitest';

import type { HighlightRenderClip } from '../../types/highlight-render-records.types';
import type { HighlightClipSpeechPort } from '../../types/highlight-clip-speech.types';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';
import { HighlightChargeOutcomeKind } from '../../../contracts/enums/highlight-charge-outcome-kind.enum';
import { HighlightModelResultKind } from '../../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightError } from '../../../contracts/errors/highlight.error';
import type { ChargePort } from '../../../contracts/ports/highlight-charge.port';
import type { EventPort } from '../../../contracts/ports/highlight-event.port';
import type { MediaToolPort } from '../../../contracts/ports/highlight-media-tool.port';
import type { MediaWorkspacePort } from '../../../contracts/ports/highlight-media-workspace.port';
import type { ModelGatewayPort } from '../../../contracts/ports/highlight-model-gateway.port';
import type { HighlightPolicyPort } from '../../../contracts/ports/highlight-policy.port';
import type { HighlightFixedCharge } from '../../../contracts/types/highlight-charge.types';
import type { HighlightNewAsset } from '../../../contracts/types/highlight-media.types';
import type {
  FencedTx,
  StageContext,
  WorkUnit,
} from '../../../contracts/types/highlight-stage.types';
import { HighlightClipVolumeAdapter } from '../../../delivery/adapters/highlight-clip-volume.adapter';
import { FakeTable } from '../../../jobs/__tests__/fixtures/highlight-fake-table.fixture';
import { HighlightRenderDirectoryAdapter } from '../../adapters/highlight-render-directory.adapter';
import { HighlightCaptionManager } from '../../managers/highlight-caption.manager';
import { HighlightCaptionCorrectionManager } from '../../managers/highlight-caption-correction.manager';
import { HighlightClipEditManager } from '../../managers/highlight-clip-edit.manager';
import { HighlightFfmpegManager } from '../../managers/highlight-ffmpeg.manager';
import { HighlightRenderOutputManager } from '../../managers/highlight-render-output.manager';
import { HighlightRenderRecordManager } from '../../managers/highlight-render-record.manager';
import { HighlightRenderUnitManager } from '../../managers/highlight-render-unit.manager';
import type { HighlightClipEditQueueRepository } from '../../repositories/highlight-clip-edit-queue.repository';
import { HighlightRenderRepository } from '../../repositories/highlight-render.repository';
import { HighlightRenderStageService } from '../../services/highlight-render-stage.service';

export const JOB_ID = 'job1';

/** What the fake charge did with each hold. */
export type ChargeLog = {
  charge: HighlightFixedCharge;
  result: 'finalized' | 'released';
};

/**
 * The RENDER stage with its real managers, repository, directory adapter, ffmpeg arguments and
 * clip store on a temporary folder. Only the ffmpeg process (mocked by the spec), the database
 * tables and the other packages' ports are fakes.
 */
export class HighlightRenderWorld {
  readonly clips = new FakeTable('clip');
  readonly renditions = new FakeTable('rendition');
  readonly assets = new FakeTable('asset');
  readonly transcript = new FakeTable('segment');
  readonly charges: ChargeLog[] = [];
  readonly frames: unknown[] = [];
  /** Answers the translation calls; null = no usable answer (the call returns nothing). */
  private translator: ((text: string) => string) | null = null;
  /** Answers the correction calls: the items of the reply, from the lines asked. */
  private corrector: (lines: { id: number; text: string }[]) => unknown[] = () => [];
  /** The clip speech port the caption manager gets; undefined = not provided. */
  clipSpeech: HighlightClipSpeechPort | undefined;
  readonly invokePlatform: Mock = vi.fn(
    async (request: { requestId: string; prompt: { user: string } }) => {
      const lines = this.askedLines(request.prompt.user);
      if (request.requestId.startsWith('hlk')) {
        return { kind: HighlightModelResultKind.OK, value: { items: this.corrector(lines) } };
      }
      if (this.translator === null) return null;
      return {
        kind: HighlightModelResultKind.OK,
        value: {
          items: lines.map((line) => ({ id: line.id, text: this.translator?.(line.text) })),
        },
      };
    },
  );
  pauseCharge = false;
  sourceMissing = false;
  /** What ffprobe says about a finished file; null = what was asked for. */
  outputDurationMs: number | null = null;
  outputSize = { width: 1080, height: 1920 };
  /** The real-ffmpeg check sets an ffprobe here. */
  realTools: MediaToolPort | null = null;
  root = '';

  readonly prisma = {
    highlightClip: this.clips,
    highlightRendition: this.renditions,
    highlightAsset: this.assets,
    highlightTranscriptSegment: this.transcript,
  };

  readonly tx = this.prisma as unknown as FencedTx;

  static async start(): Promise<HighlightRenderWorld> {
    const world = new HighlightRenderWorld();
    world.root = await mkdtemp(join(tmpdir(), 'wp8-render-'));
    await mkdir(join(world.root, 'work', JOB_ID), { recursive: true });
    await writeFile(world.sourcePath, 'source bytes');
    world.addClip('clip1', 0);
    return world;
  }

  get sourcePath(): string {
    return join(this.root, 'work', JOB_ID, 'source.mkv');
  }

  async stop(): Promise<void> {
    await rm(this.root, { recursive: true, force: true });
  }

  addClip(id: string, rank: number, status = 'PENDING'): void {
    this.clips.add({
      id,
      jobId: JOB_ID,
      rank,
      startMs: 10_000,
      endMs: 40_000,
      status,
      captions: null,
      title: 'A title',
    });
  }

  addSpeech(text: string, language: string | null): void {
    this.transcript.add({ jobId: JOB_ID, startMs: 12_000, endMs: 18_000, text, language });
  }

  /** One transcript row anywhere in the source, in source milliseconds. */
  addSpeechAt(text: string, language: string | null, startMs: number, endMs: number): void {
    this.transcript.add({ jobId: JOB_ID, startMs, endMs, text, language });
  }

  deleteClip(id: string): void {
    for (const clip of this.clips.rows) if (clip['id'] === id) clip['status'] = 'DELETED';
    for (const rendition of this.renditions.rows) {
      if (rendition['clipId'] === id) rendition['status'] = 'DELETED';
    }
  }

  /** Files on the clip volume. */
  async storedFiles(): Promise<string[]> {
    return readdir(join(this.root, 'clips', JOB_ID)).catch(() => []);
  }

  /** What is left in the job's work directory besides the source. */
  async workLeftovers(): Promise<string[]> {
    const names = await readdir(join(this.root, 'work', JOB_ID));
    return names.filter((name) => name !== 'source.mkv');
  }

  async stored(name: string): Promise<string> {
    return readFile(join(this.root, 'clips', JOB_ID, name), 'utf8');
  }

  context(overrides: Partial<StageContext['job']> = {}): StageContext {
    return {
      lease: { jobId: JOB_ID, generation: 3, owner: 'worker' },
      job: {
        id: JOB_ID,
        userId: 'alice',
        policyVersion: 4,
        durationMs: 600_000,
        outputLanguage: Locale.EN,
        aspect: HighlightAspect.BOTH,
        title: 'A title',
        contextBrief: null,
        ...overrides,
      } as StageContext['job'],
      policy: { ffmpegThreads: 2 } as StageContext['policy'],
      plan: { priceMicroUsdPerRendition: 30_000, maxOutputHeight: 1080 } as StageContext['plan'],
    };
  }

  unit(aspect = 'PORTRAIT', clipId = 'clip1'): WorkUnit {
    return {
      id: `unit-${clipId}-${aspect}`,
      stage: 'RENDER' as WorkUnit['stage'],
      unitKey: `clip:${clipId}:${aspect}`,
      phase: 0,
      attempts: 1,
      input: { clipId, aspect },
    };
  }

  translateWith(translate: (text: string) => string): void {
    this.translator = translate;
  }

  /** What the correction model answers, from the lines it was asked to check. */
  correctWith(correct: (lines: { id: number; text: string }[]) => unknown[]): void {
    this.corrector = correct;
  }

  /** The calls of one kind: `hlc` translation, `hlk` correction. */
  callsOf(
    prefix: 'hlc' | 'hlk',
  ): { requestId: string; prompt: { system: string; user: string } }[] {
    return this.invokePlatform.mock.calls
      .map(
        ([request]) => request as { requestId: string; prompt: { system: string; user: string } },
      )
      .filter((request) => request.requestId.startsWith(prefix));
  }

  private askedLines(user: string): { id: number; text: string }[] {
    const json = user.split('<captions>\n')[1]?.split('\n</captions>')[0] ?? '[]';
    return JSON.parse(json) as { id: number; text: string }[];
  }

  /** The caption manager alone, on the same fakes: no ffmpeg, no files. */
  captionManager(): HighlightCaptionManager {
    const repository = new HighlightRenderRepository(this.prisma as unknown as PrismaService);
    const gateway = { invokePlatform: this.invokePlatform } as unknown as ModelGatewayPort;
    return new HighlightCaptionManager(
      repository,
      new HighlightCaptionCorrectionManager(gateway),
      gateway,
      this.clipSpeech,
    );
  }

  /** The first clip as the caption manager reads it. */
  firstClip(): HighlightRenderClip {
    return this.clips.rows[0] as unknown as HighlightRenderClip;
  }

  stage(): HighlightRenderStageService {
    const repository = new HighlightRenderRepository(this.prisma as unknown as PrismaService);
    const workspace = this.workspace();
    const tools = this.tools();
    const store = new HighlightClipVolumeAdapter(this.root);
    const writer = {
      commit: <TResult>(_lease: unknown, write: (tx: FencedTx) => Promise<TResult>) =>
        write(this.tx),
    };
    const output = new HighlightRenderOutputManager(
      new HighlightFfmpegManager(),
      new HighlightRenderDirectoryAdapter(),
      workspace,
      tools,
      store,
    );
    const gateway = { invokePlatform: this.invokePlatform } as unknown as ModelGatewayPort;
    const captions = new HighlightCaptionManager(
      repository,
      new HighlightCaptionCorrectionManager(gateway),
      gateway,
      this.clipSpeech,
    );
    const events = {
      publish: async (_jobId: string, frame: unknown) => {
        this.frames.push(frame);
      },
    } as unknown as EventPort;
    const charge = this.charge();
    const units = new HighlightRenderUnitManager(
      repository,
      captions,
      output,
      writer,
      charge,
      workspace,
      tools,
      events,
    );
    return new HighlightRenderStageService(
      repository,
      units,
      new HighlightRenderRecordManager(repository, workspace),
      undefined,
      writer,
      charge,
      workspace,
      tools,
      store,
    );
  }

  /** The re-cut manager on the same files; the clip is clip1, cut at 2 s to 12 s of a 14 s source. */
  edits(): HighlightClipEditManager {
    const repository = new HighlightRenderRepository(this.prisma as unknown as PrismaService);
    const workspace = this.workspace();
    const tools = this.tools();
    const output = new HighlightRenderOutputManager(
      new HighlightFfmpegManager(),
      new HighlightRenderDirectoryAdapter(),
      workspace,
      tools,
      new HighlightClipVolumeAdapter(this.root),
    );
    const queue = {
      findTarget: async () => ({
        ...this.clips.rows[0],
        startMs: 2000,
        endMs: 12_000,
        job: {
          userId: 'alice',
          status: 'COMPLETED',
          durationMs: 14_000,
          outputLanguage: Locale.AR,
          policyVersion: 4,
          planSlug: 'pro',
        },
      }),
      markReady: async () => true,
      transaction: <TResult>(write: (tx: FencedTx) => Promise<TResult>) => write(this.tx),
    } as unknown as HighlightClipEditQueueRepository;
    const policy = {
      byVersion: async () => ({ config: { ffmpegThreads: 2 } }),
      planPolicy: () => ({ maxOutputHeight: 1080 }),
    } as unknown as HighlightPolicyPort;
    return new HighlightClipEditManager(queue, repository, output, workspace, tools, policy);
  }

  private charge(): ChargePort {
    return {
      withFixedCharge: async <TResult>(
        charge: HighlightFixedCharge,
        work: () => Promise<TResult>,
      ) => {
        if (this.pauseCharge) {
          return { kind: HighlightChargeOutcomeKind.PAUSED, reason: HighlightPauseReason.CREDITS };
        }
        try {
          const value = await work();
          this.charges.push({ charge, result: 'finalized' });
          return {
            kind: HighlightChargeOutcomeKind.COMPLETED,
            value,
            chargedMicroUsd: charge.amountMicroUsd,
          };
        } catch (error: unknown) {
          this.charges.push({ charge, result: 'released' });
          throw error;
        }
      },
    } as unknown as ChargePort;
  }

  private workspace(): MediaWorkspacePort {
    return {
      jobDirectory: async (jobId: string) => join(this.root, 'work', jobId),
      findAsset: async () => (this.sourceMissing ? null : { id: 'source' }),
      openAsset: async () => {
        if (this.sourceMissing) {
          throw new HighlightError(HighlightErrorCode.HIGHLIGHT_ASSET_MISSING);
        }
        return this.sourcePath;
      },
      // As media's workspace: the same path replaces its row.
      registerAsset: async (_tx: FencedTx, asset: HighlightNewAsset) => {
        const existing = this.assets.rows.find((row) => row['relativePath'] === asset.relativePath);
        const row = existing ?? this.assets.add({ relativePath: asset.relativePath });
        Object.assign(row, asset, { deletedAt: null });
        return row;
      },
    } as unknown as MediaWorkspacePort;
  }

  private tools(): MediaToolPort {
    if (this.realTools !== null) return this.realTools;
    return {
      probeFile: async (path: string) => {
        const source = path === this.sourcePath;
        return {
          durationMs: source ? 600_000 : (this.outputDurationMs ?? 30_000),
          width: source ? 1920 : this.outputSize.width,
          height: source ? 1080 : this.outputSize.height,
          framesPerSecond: 30,
          videoCodec: 'h264',
          audioCodec: 'aac',
          hasVideo: true,
          hasAudio: true,
          bytes: 10n,
        };
      },
    } as unknown as MediaToolPort;
  }
}
