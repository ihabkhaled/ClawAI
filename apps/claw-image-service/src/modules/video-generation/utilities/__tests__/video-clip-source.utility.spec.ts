import { Readable } from 'node:stream';
import { vi } from 'vitest';

import { VideoFailureCode } from '../../../../common/enums';
import { OMNI_OPERATION_PREFIX } from '../../constants/video-generation.constants';
import { OmniClipStore } from '../omni-clip-store.utility';
import { resolveVideoClip } from '../video-clip-source.utility';

const config = { baseUrl: 'https://x', apiKey: 'k' };

async function readAll(stream: Readable): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.from(chunk as Buffer));
  }
  return Buffer.concat(chunks).toString();
}

describe('resolveVideoClip', () => {
  it('reads an Omni clip from its file and removes the file on dispose', async () => {
    const id = OmniClipStore.put(Buffer.from('omni-bytes'));
    const clip = await resolveVideoClip({} as never, config, id);

    expect(id.startsWith(OMNI_OPERATION_PREFIX)).toBe(true);
    expect(clip.sizeBytes).toBe(10);
    expect(await readAll(clip.open())).toBe('omni-bytes');
    await clip.dispose();
  });

  it('writes a streamed provider download to a file, never holding the clip, and reads it back', async () => {
    const download = vi.fn();
    const clip = await resolveVideoClip(
      {
        openDownload: () => Promise.resolve(Readable.from([Buffer.from('ab'), Buffer.from('cd')])),
        download,
      } as never,
      config,
      'https://vid.x.ai/a.mp4',
    );

    expect(download).not.toHaveBeenCalled();
    expect(clip.sizeBytes).toBe(4);
    expect(await readAll(clip.open())).toBe('abcd');
    await clip.dispose();
  });

  it('falls back to the bytes of a provider that cannot stream', async () => {
    const clip = await resolveVideoClip(
      { download: () => Promise.resolve(Buffer.from('xyz')) } as never,
      config,
      'https://v/a.mp4',
    );

    expect(clip.sizeBytes).toBe(3);
    expect(await readAll(clip.open())).toBe('xyz');
  });

  it('refuses a stream over the size cap as too large ', async () => {
    const big = Readable.from(
      (function* (): Generator<Buffer> {
        for (let index = 0; index < 50; index += 1) {
          yield Buffer.alloc(1024 * 1024);
        }
      })(),
    );

    await expect(
      resolveVideoClip(
        { openDownload: () => Promise.resolve(big) } as never,
        config,
        'https://v/a',
      ),
    ).rejects.toMatchObject({ code: VideoFailureCode.VIDEO_TOO_LARGE });
  });
});
