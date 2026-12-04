/* eslint-disable security/detect-non-literal-fs-filename -- this test's own temp directory */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MediaLinkCaptionSource, MediaLinkFailureCode } from '@claw/shared-types';

import { BoundedProcessError } from '../../../common/utilities/process.utility';
import type { LiveMediaGuardService } from '../../file-scan/services/live-media-guard.service';
import { MediaLinkProbeManager } from '../managers/media-link-probe.manager';
import type { MediaLinkToolManager } from '../managers/media-link-tool.manager';
import type { MediaLinkProbe } from '../types/media-link.types';

const PROBE = { raw: '{}' } as MediaLinkProbe;
const TRACK = { key: 'en', source: MediaLinkCaptionSource.MANUAL };
const YOUTUBE = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';

describe('MediaLinkProbeManager captions', () => {
  it('gives up on a scan that outlasts the request with TIMEOUT, not "no captions"', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'ml-probe-spec-'));
    const tool = {
      run: async () => {
        await writeFile(
          join(directory, 'captions.en.vtt'),
          'WEBVTT\n\n00:01.000 --> 00:02.000\nhi\n',
        );
        return { exitCode: 0, stdout: '', lines: [] };
      },
    } as unknown as MediaLinkToolManager;
    const guard = {
      assertCaptionBytes: () => new Promise<void>(() => {}),
    } as unknown as LiveMediaGuardService;
    const manager = new MediaLinkProbeManager(tool, guard);
    try {
      await expect(
        manager.captions(PROBE, YOUTUBE, TRACK, directory, AbortSignal.timeout(50)),
      ).rejects.toMatchObject({ code: MediaLinkFailureCode.TIMEOUT });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 5000);

  it('does not retry once the request has no time left', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'ml-probe-spec-'));
    const request = new AbortController();
    const run = vi.fn(async () => {
      request.abort();
      throw new BoundedProcessError('PROCESS_ABORTED');
    });
    const manager = new MediaLinkProbeManager(
      { run } as unknown as MediaLinkToolManager,
      {} as LiveMediaGuardService,
    );
    try {
      await expect(
        manager.captions(PROBE, YOUTUBE, TRACK, directory, request.signal),
      ).rejects.toMatchObject({ code: MediaLinkFailureCode.TIMEOUT });
      expect(run).toHaveBeenCalledTimes(1);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
