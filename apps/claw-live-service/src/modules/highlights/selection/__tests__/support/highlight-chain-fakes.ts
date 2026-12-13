// The edges of the pipeline, faked for the whole-chain spec: the source probe, yt-dlp and ffmpeg
// (they write small real files), speech-to-text, search, the model gateway (every reply goes
// through the request's own schema), charging and the event bus. Nothing calls a model or a network.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { HighlightStage } from '@claw/shared-types';

import { HighlightChargeOutcomeKind } from '../../../contracts/enums/highlight-charge-outcome-kind.enum';
import { HighlightModelResultKind } from '../../../contracts/enums/highlight-model-result-kind.enum';
import type { HighlightEventDraft } from '../../../contracts/types/highlight-event.types';
import type { HighlightFixedCharge } from '../../../contracts/types/highlight-charge.types';
import type { HighlightModelRequest } from '../../../contracts/types/highlight-model.types';
import type {
  HighlightDownloadRequest,
  HighlightScanRequest,
  HighlightSheetRequest,
} from '../../../contracts/types/highlight-media.types';
import { HighlightTranscriptionOutcomeKind } from '../../../analysis/enums/highlight-transcription-outcome-kind.enum';
import { assertHighlightModelRequest } from '../../../models/utilities/highlight-model-request.utility';

export const CHAIN_DURATION_MS = 600_000;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
// SCAN's sweep sheet covers 8 s of source now: 4x4 cells, two frames a second.
const SHEET_MS = 8_000;

async function put(path: string, bytes: Buffer): Promise<void> {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a file in this spec's own temp directory
  await mkdir(dirname(path), { recursive: true });
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a file in this spec's own temp directory
  await writeFile(path, bytes);
}

type Rendered = { width: number; height: number; durationMs: number };

export class HighlightChainWorld {
  readonly published: { jobId: string; event: HighlightEventDraft }[] = [];
  readonly picked: HighlightModelRequest<unknown>[] = [];
  readonly charges: HighlightFixedCharge[] = [];
  readonly looks: HighlightSheetRequest[] = [];
  private readonly rendered = new Map<string, Rendered>();

  readonly probe = {
    inspect: async () => ({
      source: { sourceIdentity: 'example:1' },
      facts: {
        durationMs: CHAIN_DURATION_MS,
        title: 'Grand final',
        width: 1920,
        height: 1080,
        reportedBytes: 1_000_000n,
      },
      estimatedBytes: 1_000_000n,
    }),
  };

  readonly media = {
    probeFile: async (path: string) => {
      const output = this.rendered.get(path);
      return {
        durationMs: output?.durationMs ?? CHAIN_DURATION_MS,
        width: output?.width ?? 1920,
        height: output?.height ?? 1080,
        framesPerSecond: 30,
        videoCodec: 'h264',
        audioCodec: 'aac',
        hasVideo: true,
        hasAudio: true,
        bytes: 1_000n,
      };
    },
    download: async (request: HighlightDownloadRequest) => {
      const path = join(request.targetDirectory, 'source.mp4');
      await put(path, Buffer.from('not really a video'));
      return { path, info: await this.media.probeFile(path) };
    },
    extractAudio: async (request: { outputPath: string }) =>
      put(request.outputPath, Buffer.from('RIFF....WAVE')),
    extractFrames: async () => [],
    // The close look: one small sheet for the candidate's span, in the output folder the caller named.
    extractSheets: async (request: HighlightSheetRequest) => {
      const path = join(request.outputDirectory, 'sheet-00000.jpg');
      await put(path, JPEG);
      this.looks.push(request);
      return [{ index: 0, startMs: request.startMs, endMs: request.endMs, path }];
    },
    scan: async (request: HighlightScanRequest) => {
      const signals = [];
      for (let at = request.startMs / 1_000; at < request.endMs / 1_000; at += 1) {
        signals.push({
          second: at,
          loudnessLufs: -20,
          motion: 1,
          cuts: 0,
          frozen: false,
          black: false,
          silent: at % 45 === 0,
          speech: null,
        });
      }
      const sheets = [];
      const directory = request.sheets?.directory ?? '';
      for (let index = 0; request.startMs + index * SHEET_MS < request.endMs; index += 1) {
        const startMs = request.startMs + index * SHEET_MS;
        const path = join(directory, `sheet-${String(index)}.jpg`);
        await put(path, JPEG);
        sheets.push({ index, startMs, endMs: Math.min(request.endMs, startMs + SHEET_MS), path });
      }
      return { signals, sheets };
    },
  };

  readonly ffmpeg = {
    measureLoudness: async () => null,
    encodeVideo: async (input: {
      outputPath: string;
      cut: { durationMs: number };
      geometry: { width: number; height: number };
    }) => {
      await put(input.outputPath, Buffer.from('clip bytes'));
      this.rendered.set(input.outputPath, { ...input.geometry, durationMs: input.cut.durationMs });
    },
    writeThumbnail: async (input: { outputPath: string }) => put(input.outputPath, JPEG),
  };

  readonly transcription = {
    transcribe: async () => ({
      kind: HighlightTranscriptionOutcomeKind.OK,
      reply: {
        text: 'what a round that was',
        noSpeech: false,
        language: 'en',
        provider: 'stt',
        model: 'stt-1',
        costKnown: false,
        costMicroUsd: 0,
        durationSeconds: 20,
      },
    }),
  };

  readonly search = { search: async () => [] };

  readonly gateway = {
    invokePlatform: async (request: HighlightModelRequest<unknown>) => {
      assertHighlightModelRequest(request);
      if (request.stage === HighlightStage.RESEARCH) {
        return this.answer(request, {
          category: 'GAME',
          topic: 'a tournament final',
          confidence: 0.9,
          queries: [],
        });
      }
      // The caption check at RENDER finds nothing to correct.
      if (request.stage === HighlightStage.RENDER) return this.answer(request, { items: [] });
      if (request.stage !== HighlightStage.OBSERVE)
        throw new Error(`unexpected platform call ${request.stage}`);
      // One moment in the first sheet of each request, described in its own words.
      const from = Number(/Image 1: seconds (\d+)/u.exec(request.prompt.user)?.[1] ?? 0);
      return this.answer(request, {
        summary: 'players fight',
        events: [
          {
            fromSecond: from + 20,
            toSecond: from + 45,
            tags: ['funny'],
            intensity: 8,
            why: `Moment number ${String(from)} where player ${String(from)} turns it around`,
          },
        ],
      });
    },
    invokePicked: async (request: HighlightModelRequest<unknown> & { position: number }) => {
      assertHighlightModelRequest(request);
      this.picked.push(request);
      if (request.stage === HighlightStage.COPY) {
        return this.answer(request, {
          title: `Final round ${request.requestId.split(':')[3] ?? ''}`,
          description: 'The turning point of the final.',
          tags: ['final', 'clutch'],
        });
      }
      const keys = [...request.prompt.user.matchAll(/CANDIDATE (c\d+):/gu)].map(
        (match) => match[1] ?? '',
      );
      return this.answer(request, {
        scores: keys.map((candidateId) => ({
          candidateId,
          hook: 6 + (Number(candidateId.slice(1)) % 4),
          payoff: 8,
          standalone: 8,
          categoryFit: 8,
          category: 'FUNNY',
          keep: true,
          why: `The play at ${candidateId} wins the round`,
          framesSupport: request.images.length > 0 ? true : null,
        })),
      });
    },
    admitPicks: async () => [],
  };

  readonly charge = {
    withFixedCharge: async <TResult>(
      charge: HighlightFixedCharge,
      work: () => Promise<TResult>,
    ) => {
      this.charges.push(charge);
      return {
        kind: HighlightChargeOutcomeKind.COMPLETED,
        value: await work(),
        chargedMicroUsd: charge.amountMicroUsd,
      };
    },
    reserveSpend: async () => {
      throw new Error('the fake gateway reserves nothing');
    },
    settleSpend: async () => 0n,
  };

  readonly events = {
    publish: async (jobId: string, event: HighlightEventDraft) => {
      this.published.push({ jobId, event });
    },
    discard: async () => {},
  };

  private answer(request: HighlightModelRequest<unknown>, raw: unknown): Record<string, unknown> {
    // A pick's answer names the pick: another model would mean a replacement answered (ADR-255).
    const provider: unknown = Reflect.get(request, 'provider');
    const model: unknown = Reflect.get(request, 'model');
    return {
      kind: HighlightModelResultKind.OK,
      value: request.schema.parse(raw),
      provider: typeof provider === 'string' ? provider : 'fake',
      model: typeof model === 'string' ? model : 'fake',
      inputTokens: 1,
      outputTokens: 1,
      costMicroUsd: null,
      chargedMicroUsd: 0n,
      replayed: false,
    };
  }
}
