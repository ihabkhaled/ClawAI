import { FileErrorCode, FileFormat, FileOrigin } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import type { TransformJobManager } from '../../../file-transform/managers/transform-job.manager';
import type { TransformSlotsManager } from '../../../file-transform/managers/transform-slots.manager';
import type { TransformSourceManager } from '../../../file-transform/managers/transform-source.manager';
import type { TransformSource } from '../../../file-transform/types/file-transform.types';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import type { ComposeDto } from '../../dto/compose.dto';
import { ComposeSlotsManager } from '../../managers/compose-slots.manager';
import { ComposeStopsManager } from '../../managers/compose-stops.manager';
import { ComposeService } from '../compose.service';

const source = (name: string): TransformSource => ({
  path: `/staged/${name}`,
  format: FileFormat.PNG,
  bytes: 10,
  name,
  provenance: { origin: FileOrigin.UPLOAD },
});

const request = {
  userId: 'u1',
  requestId: 'r1',
  kind: 'motion',
  spec: { scenes: [{ assetId: 'file-a' }, { assetId: 'file-b' }], voiceAssetId: 'file-v' },
} as unknown as ComposeDto;

async function open(enabled: boolean, busyShortJobs = 0) {
  const rows = [
    storedRow('file.compose.enabled', String(enabled)),
    storedRow('file.compose.yieldToShortMs', '0'),
  ];
  const settings = await createLoadedSettingsReader(async () => rows);
  const sources = {
    load: vi.fn(async () => ({
      ok: true as const,
      sources: [source('x.png'), source('y.png'), source('z.mp3'), source('text-1.json')],
    })),
  };
  const jobs = {
    run: vi.fn(async () => ({
      ok: true as const,
      format: FileFormat.MP4,
      outputs: [],
      lossNotes: [],
      missed: [],
    })),
  };
  const shortJobs = { activeCount: () => busyShortJobs };
  const stops = new ComposeStopsManager();
  const service = new ComposeService(
    sources as unknown as TransformSourceManager,
    jobs as unknown as TransformJobManager,
    new ComposeSlotsManager(settings),
    stops,
    shortJobs as unknown as TransformSlotsManager,
    settings,
  );
  return { service, sources, jobs, stops };
}

describe('ComposeService', () => {
  it('refuses every render while the switch is off', async () => {
    const { service, sources } = await open(false);
    const { result } = await service.run(request, new AbortController().signal);
    expect(result).toMatchObject({ ok: false, errorCode: FileErrorCode.ENGINE_UNAVAILABLE });
    expect(sources.load).not.toHaveBeenCalled();
  });

  it('asks for the stored files the spec names and sends the spec first', async () => {
    const { service, sources, jobs } = await open(true);
    await service.run(request, new AbortController().signal);
    const [asked] = sources.load.mock.calls[0] as unknown as [{ sources: { fileId: string }[] }];
    expect(asked.sources.map((entry) => entry.fileId)).toEqual(['file-a', 'file-b', 'file-v']);
    const [job] = jobs.run.mock.calls[0] as unknown as [{ sources: TransformSource[] }];
    expect(job.sources.map((entry) => entry.name)).toEqual([
      'spec.json',
      'file-a',
      'file-b',
      'file-v',
    ]);
  });

  it('turns a refused source into a refusal and never starts the job', async () => {
    const { service, sources, jobs } = await open(true);
    sources.load.mockResolvedValueOnce({
      ok: false,
      errorCode: FileErrorCode.SOURCE_MISSING,
    } as never);
    const { result } = await service.run(request, new AbortController().signal);
    expect(result).toMatchObject({ ok: false, errorCode: FileErrorCode.SOURCE_MISSING });
    expect(jobs.run).not.toHaveBeenCalled();
  });

  it('does not start the same request twice', async () => {
    const { service, stops } = await open(true);
    stops.begin('u1', 'r1', new AbortController().signal);
    const { result } = await service.run(request, new AbortController().signal);
    expect(result).toMatchObject({ ok: false, errorCode: FileErrorCode.BUSY });
  });

  it('answers a stopped render with a refusal and keeps nothing', async () => {
    const { service, jobs, stops } = await open(true);
    jobs.run.mockImplementationOnce(async () => {
      stops.stop('u1', 'r1');
      return { ok: true, format: FileFormat.MP4, outputs: [], lossNotes: [], missed: [] };
    });
    const { result } = await service.run(request, new AbortController().signal);
    expect(result).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.TIMEOUT,
      errorParams: { reason: 'stopped' },
    });
  });
});
