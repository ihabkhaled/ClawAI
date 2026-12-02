// The real-ffprobe check of an uploaded file (ADR-254). It runs only with HIGHLIGHT_FFMPEG_SPEC=1, on
// a Linux machine with the image's ffmpeg (the live container). Real files are made with ffmpeg;
// the check and the worker's copy run through the real bounded tool, with its protocol and format
// whitelists. Only the database is a fake.

import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { HighlightErrorCode, HighlightSourceKind, HighlightStage } from '@claw/shared-types';

import { runBoundedProcess } from '../../../../common/utilities/process.utility';
import { HighlightUploadStatus } from '../../../../generated/prisma';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { StageContext, WorkUnit } from '../../contracts/types/highlight-stage.types';
import { HighlightMediaFilesAdapter } from '../../media/adapters/highlight-media-files.adapter';
import { HighlightAcquireStageService } from '../../media/services/highlight-acquire-stage.service';
import { HighlightFfmpegRunnerService } from '../../media/services/highlight-ffmpeg-runner.service';
import { HighlightMediaToolService } from '../../media/services/highlight-media-tool.service';
import { HighlightUploadSourceService } from '../../media/services/highlight-upload-source.service';
import { createMediaWorld } from '../../media/__tests__/support/highlight-media-world';
import { HighlightKeyedQueueService } from '../../shared/services/highlight-keyed-queue.service';
import { HighlightUploadFilesAdapter } from '../adapters/highlight-upload-files.adapter';
import { HighlightUploadValidatorService } from '../services/highlight-upload-validator.service';
import { createUploadRoot, FakeUploadRepository } from './support/highlight-upload-world';

const ENABLED = process.env['HIGHLIGHT_FFMPEG_SPEC'] === '1';
const GIB = 1024 ** 3;

async function ffmpeg(args: string[]): Promise<void> {
  const result = await runBoundedProcess('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...args], {
    timeoutMs: 120_000,
    maxOutputBytes: 1024 * 1024,
  });
  if (result.exitCode !== 0) throw new Error(`ffmpeg failed: ${result.stderrTail}`);
}

const video = ['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=15:duration=20'];
const audio = ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=20'];

describe.skipIf(!ENABLED)('uploaded files through the real ffprobe', () => {
  let upload: Awaited<ReturnType<typeof createUploadRoot>>;
  let made: string;
  let repository: FakeUploadRepository;
  let validator: HighlightUploadValidatorService;

  /** Files by what a user might pick. The name each carries is never used by the service. */
  const files = new Map<string, Buffer>();

  beforeAll(async () => {
    made = (await import('node:os')).tmpdir();
    const folder = join(made, `upload-ffmpeg-${String(Date.now())}`);
    await mkdir(folder, { recursive: true });
    const build = async (name: string, args: string[]): Promise<void> => {
      const path = join(folder, name);
      await ffmpeg([...args, path]);
      files.set(name, await readFile(path));
    };
    await build('good.mp4', [...video, ...audio, '-c:v', 'libx264', '-c:a', 'aac', '-shortest']);
    await build('silent.mp4', [...video, '-c:v', 'libx264']);
    await build('good.webm', [
      ...video,
      ...audio,
      '-c:v',
      'libvpx',
      '-c:a',
      'libvorbis',
      '-shortest',
    ]);
    await build('good.mkv', [...video, ...audio, '-c:v', 'libx264', '-c:a', 'aac', '-shortest']);
    await build('music.mp4', [...audio, '-c:a', 'aac']);
    await build('stream.ts', [...video, '-c:v', 'libx264', '-f', 'mpegts']);
    await build('clip.flv', [...video, '-c:v', 'flv', '-f', 'flv']);
    await build('picture.png', [
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=64x64:rate=1:duration=1',
      '-frames:v',
      '1',
    ]);
    files.set(
      'notes.txt',
      Buffer.from('this is not a video, it only has a video name\n'.repeat(500)),
    );
    files.set(
      'playlist.m3u8',
      Buffer.from(
        '#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:10,\nfile:///etc/passwd\nhttp://127.0.0.1/x.ts\n#EXT-X-ENDLIST\n',
      ),
    );
    files.set(
      'concat.txt',
      Buffer.from("ffconcat version 1.0\nfile '/etc/passwd'\nfile 'http://127.0.0.1/x'\n"),
    );
    files.set(
      'bundle.zip',
      Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(4000, 7)]),
    );
  }, 300_000);

  beforeEach(async () => {
    upload = await createUploadRoot();
    repository = new FakeUploadRepository();
    const mediaFiles = new HighlightMediaFilesAdapter();
    const tool = new HighlightMediaToolService(
      upload.root,
      mediaFiles,
      new HighlightFfmpegRunnerService(),
      {} as never,
      {} as never,
    );
    validator = new HighlightUploadValidatorService(
      upload.root,
      new HighlightUploadFilesAdapter(),
      repository as never,
      new HighlightKeyedQueueService(),
      tool,
    );
  });

  afterEach(async () => {
    await upload.remove();
  });

  async function check(
    data: Buffer,
    maxSeconds = 1800,
  ): Promise<{ status: string; code: string | null; row: { id: string } }> {
    const row = await repository.create({
      userId: 'alice',
      extension: 'mp4',
      sizeBytes: BigInt(data.length),
      chunkBytes: 4_194_304,
      totalChunks: 1,
    });
    const directory = join(upload.root, 'uploads', row.id);
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, 'upload.part'), data);
    await repository.transition(
      row.id,
      [HighlightUploadStatus.UPLOADING],
      HighlightUploadStatus.VALIDATING,
    );
    await validator.validate((await repository.findById(row.id)) ?? row, {
      maxSeconds,
      maxHeight: 1080,
      maxBytes: BigInt(4 * GIB),
    });
    const after = await repository.findById(row.id);
    return { status: after?.status ?? '', code: after?.failureCode ?? null, row };
  }

  it.each(['good.mp4', 'silent.mp4', 'good.webm', 'good.mkv'])('accepts %s', async (name) => {
    const data = files.get(name) ?? Buffer.alloc(0);
    const result = await check(data);
    expect([name, result.status]).toEqual([name, HighlightUploadStatus.READY]);
    const row = await repository.findById(result.row.id);
    expect(row?.sha256).toBe(createHash('sha256').update(data).digest('hex'));
    expect(row?.durationMs).toBeGreaterThan(15_000);
    expect(row).toMatchObject({ width: 320, height: 180 });
    expect(await readdir(join(upload.root, 'uploads', result.row.id))).toEqual(['source.bin']);
  });

  it.each([
    ['notes.txt', HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE],
    ['playlist.m3u8', HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE],
    ['concat.txt', HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE],
    ['bundle.zip', HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE],
    ['picture.png', HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE],
    ['stream.ts', HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED],
    ['clip.flv', HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED],
    ['music.mp4', HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO],
  ])('refuses %s and removes it', async (name, code) => {
    const result = await check(files.get(name) ?? Buffer.alloc(0));
    expect([name, result.status, result.code]).toEqual([
      name,
      HighlightUploadStatus.REJECTED,
      code,
    ]);
    expect(await readdir(join(upload.root, 'uploads'))).toEqual([]);
  });

  it('refuses a good video that is longer than the plan', async () => {
    const result = await check(files.get('good.mp4') ?? Buffer.alloc(0), 5);
    expect([result.status, result.code]).toEqual([
      HighlightUploadStatus.REJECTED,
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
    ]);
  });

  it('never reads a file a playlist names: the whitelist stops it before any open', async () => {
    // Had ffprobe followed the playlist it would have opened /etc/passwd or a socket; the answer
    // is the same refusal as for any unreadable file, and the check finished quickly.
    const started = Date.now();
    const result = await check(files.get('playlist.m3u8') ?? Buffer.alloc(0));
    expect(result.code).toBe(HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE);
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('ACQUIRE copies a real uploaded mp4, verifies it again and records the SOURCE asset', async () => {
    const data = files.get('good.mp4') ?? Buffer.alloc(0);
    const world = await createMediaWorld({ diskBudgetBytes: 100 * GIB });
    try {
      const tool = new HighlightMediaToolService(
        world.root,
        world.files,
        new HighlightFfmpegRunnerService(),
        {} as never,
        {} as never,
      );
      const directory = join(world.root, 'uploads', 'upl1');
      await mkdir(directory, { recursive: true });
      await writeFile(join(directory, 'source.bin'), data);
      const stage = new HighlightAcquireStageService(
        world.root,
        world.files,
        tool,
        world.workspace,
        { register: vi.fn() } as never,
        new HighlightUploadSourceService(world.root, world.files),
      );
      const ctx = {
        lease: { jobId: 'job1', generation: 1, owner: 'w' },
        job: {
          id: 'job1',
          sourceKind: HighlightSourceKind.UPLOAD,
          sourceUploadId: 'upl1',
          sourceIdentity: createHash('sha256').update(data).digest('hex'),
          durationMs: 20_000,
        },
        policy: { maxSourceBytes: 8 * GIB, maxSourceHeight: 1080 },
        plan: { maxSourceSeconds: 1800 },
      } as unknown as StageContext;
      const outcome = await stage.runUnit(
        ctx,
        { input: {} } as unknown as WorkUnit,
        new AbortController().signal,
        () => {},
      );
      expect(outcome.kind).toBe(HighlightUnitOutcomeKind.DONE);
      expect(await readFile(join(world.root, 'work', 'job1', 'source.mp4'))).toEqual(data);
      expect(HighlightStage.ACQUIRE).toBe('ACQUIRE');
    } finally {
      await world.remove();
    }
  });
});
