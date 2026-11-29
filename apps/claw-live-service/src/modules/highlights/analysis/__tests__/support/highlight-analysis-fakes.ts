// The fake media, charge and model ports of the analysis specs. Nothing runs ffmpeg and nothing
// calls a model.
import { join } from 'node:path';

import { HighlightErrorCode } from '@claw/shared-types';
import { type Mock, vi } from 'vitest';

import { HighlightChargeOutcomeKind } from '../../../contracts/enums/highlight-charge-outcome-kind.enum';
import { HighlightModelResultKind } from '../../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightError } from '../../../contracts/errors/highlight.error';
import type { HighlightFixedCharge } from '../../../contracts/types/highlight-charge.types';
import type {
  HighlightAssetRef,
  HighlightNewAsset,
} from '../../../contracts/types/highlight-media.types';
import type { HighlightPlatformModelRequest } from '../../../contracts/types/highlight-model.types';
import type { HighlightAnalysisFakeDb } from './highlight-analysis-fake-db';
import type { HighlightMemoryFiles } from './highlight-memory-files';

type Fakes<TName extends string> = Record<TName, Mock>;

export function fakeWorkspace(
  db: HighlightAnalysisFakeDb,
  gone: ReadonlySet<string>,
  root: string,
  jobDirectory: string,
): Fakes<'jobDirectory' | 'registerAsset' | 'findAsset' | 'listAssets' | 'openAsset'> {
  const assetsOf = (kind: string): HighlightAssetRef[] =>
    db
      .rows('highlightAsset')
      .filter((row) => row['kind'] === kind) as unknown as HighlightAssetRef[];
  return {
    jobDirectory: vi.fn(async () => jobDirectory),
    registerAsset: vi.fn(async (_tx: unknown, asset: HighlightNewAsset) =>
      db.insert('highlightAsset', { ...asset }),
    ),
    findAsset: vi.fn(async (_jobId: string, kind: string) => assetsOf(kind)[0] ?? null),
    listAssets: vi.fn(async (_jobId: string, kind: string) => assetsOf(kind)),
    openAsset: vi.fn(async (asset: HighlightAssetRef) => {
      if (gone.has(asset.relativePath)) {
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_ASSET_MISSING);
      }
      return join(root, asset.relativePath);
    }),
  };
}

export function fakeTool(files: HighlightMemoryFiles): Fakes<'probeFile' | 'extractAudio'> {
  return {
    probeFile: vi.fn(async () => ({ hasAudio: true })),
    extractAudio: vi.fn(async (request: { outputPath: string }) => {
      files.stored.set(request.outputPath, Buffer.from('RIFF-wav'));
    }),
  };
}

/** `dues[i]` is what billing would settle for `charges[i]`: never more than the held amount. */
export function fakeCharge(
  charges: HighlightFixedCharge[],
  dues: bigint[] = [],
): Fakes<'withFixedCharge'> {
  return {
    withFixedCharge: vi.fn(
      async (
        request: HighlightFixedCharge,
        work: () => Promise<unknown>,
        dueFor?: (value: unknown) => bigint,
      ) => {
        const value = await work();
        const due = dueFor?.(value) ?? request.amountMicroUsd;
        charges.push(request);
        dues.push(due);
        return { kind: HighlightChargeOutcomeKind.COMPLETED, value, chargedMicroUsd: due };
      },
    ),
  };
}

export function fakeModels(
  requests: HighlightPlatformModelRequest<unknown>[],
  answer: { reply: unknown },
): Fakes<'invokePlatform' | 'invokePicked'> {
  return {
    invokePlatform: vi.fn(async (request: HighlightPlatformModelRequest<unknown>) => {
      requests.push(request);
      return {
        kind: HighlightModelResultKind.OK,
        value: request.schema.parse(answer.reply),
        provider: 'platform',
        model: 'vision-model',
      };
    }),
    invokePicked: vi.fn(),
  };
}
