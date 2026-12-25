import { vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { httpRequest } from '../../../../common/utilities';
import { writeStoryboard } from '../../../video-director';
import type { AssembledContext } from '../../types/context.types';
import { VideoGenerationManager } from '../video-generation.manager';
import { VideoProjectDispatchManager } from '../video-project-dispatch.manager';

vi.mock('../../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service test-token',
}));
vi.mock('../../../video-director', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  writeStoryboard: vi.fn(),
}));

const mockedHttp = vi.mocked(httpRequest);
const mockedWrite = vi.mocked(writeStoryboard);

const LIMITS = {
  enabled: true,
  limits: {
    maxShots: 12,
    maxMaterialChars: 4_000,
    maxOutputTokens: 2_000,
    maxSayCharsPerSecond: 15,
  },
  defaults: { seconds: 15, maxSeconds: 60, height: 720 },
  look: { filmedEnabled: true, drawnEnabled: true },
};

type Media = Record<string, unknown>;

interface Sent {
  clip: Record<string, unknown> | undefined;
  project: Record<string, unknown> | undefined;
  content: string;
}

const boardOf = (...seconds: number[]) => ({
  kind: 'filmed',
  shots: seconds.map((value, index) => ({ id: `s${String(index + 1)}`, seconds: value })),
});

let scenes: 'one' | 'several' | undefined;
let clipRefusal: { code: string; message: string } | undefined;
let projectsOn: boolean;
let askPlanner: ReturnType<typeof vi.fn>;

async function run(text: string, media: Media | undefined): Promise<Sent> {
  const manager = new VideoGenerationManager(
    { hasPlanFeatureFor: vi.fn().mockResolvedValue(true) } as never,
    { askPlanner } as never,
    new VideoProjectDispatchManager({ askPlanner } as never),
  );
  const response = await manager.generate({
    provider: 'VIDEO_GROK',
    model: 'grok-imagine-video-1.5-lite',
    context: {
      userId: 'user-1',
      threadMessages: [{ role: 'USER', content: text, id: 'm1', threadId: 't1', metadata: null }],
      fileContents: [],
      researchEvidence: [],
      platformOrigin: 'https://claw-ai.co',
      turnIntent: {
        kind: 'VIDEO',
        source: 'MODEL',
        confidence: 0.9,
        ...(media === undefined ? {} : { media }),
      },
    } as unknown as AssembledContext,
    startTime: Date.now(),
    usedFallback: false,
    userId: 'user-1',
    isAutoMode: true,
  });
  const bodyOf = (path: string): Record<string, unknown> | undefined =>
    mockedHttp.mock.calls.find(([call]) => call.url.endsWith(path))?.[0].body as
      Record<string, unknown> | undefined;
  return {
    clip: bodyOf('/internal/videos/generate'),
    project: bodyOf('/internal/video-projects'),
    content: response.content,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(AppConfig, 'get').mockReturnValue({
    IMAGE_SERVICE_URL: 'http://image.test',
  } as unknown as ReturnType<typeof AppConfig.get>);
  scenes = 'one';
  clipRefusal = undefined;
  projectsOn = true;
  askPlanner = vi.fn(async (_prompt: string, _max: number, parse: (raw: string) => unknown) =>
    parse(
      JSON.stringify({
        prompt: 'A cup of coffee on a table, steam rising, slow push-in.',
        ...(scenes === undefined ? {} : { scenes }),
      }),
    ),
  );
  mockedWrite.mockResolvedValue({
    ok: true,
    storyboard: boardOf(3, 3) as never,
    repaired: false,
  });
  mockedHttp.mockImplementation((async (call: { url: string }) => {
    if (call.url.includes('/director-limits')) {
      return { ok: true, status: 200, data: { ...LIMITS, enabled: projectsOn } };
    }
    if (call.url.endsWith('/internal/video-projects')) {
      return { ok: true, status: 201, data: { projectId: 'proj-1' } };
    }
    return clipRefusal === undefined
      ? { ok: true, status: 201, data: { generationId: 'gen-1' } }
      : { ok: false, status: 400, data: clipRefusal };
  }) as never);
});

// [language, message, media the router read, seconds sent, size sent]
const ONE_CLIP: Array<[string, string, Media | undefined, number | undefined, number | undefined]> =
  [
    [
      'en',
      'make a real filmed video, 5 seconds, 480p: a cup of coffee with steam',
      { seconds: 5, height: 480, look: 'FILMED' },
      5,
      480,
    ],
    ['en', 'video of a cat', undefined, undefined, undefined],
    ['en', 'clip: waves, 6s', { seconds: 6 }, 6, undefined],
    ['ar', 'فيديو لقطة قهوة ٥ ثواني', { seconds: 5 }, 5, undefined],
    ['ar', 'اصنع فيديو قصير للبحر', undefined, undefined, undefined],
    ['arz', 'اعملي فيديو ٥ ثواني لكوباية قهوة سخنة', { seconds: 5 }, 5, undefined],
    ['arz', 'عايز فيديو قطة بتلعب', undefined, undefined, undefined],
    ['arz', 'صورلي مشهد واحد للنيل وقت الغروب ٨ ثواني 720p', { seconds: 8 }, 8, 720],
    ['fr', 'vidéo de 5 secondes : un café fumant', { seconds: 5 }, 5, undefined],
    ['fr', 'filme un chat', undefined, undefined, undefined],
    ['es', 'vídeo de 7 segundos de un gato', { seconds: 7 }, 7, undefined],
    ['es', 'hazme un clip de la playa', undefined, undefined, undefined],
    ['de', 'Video: Kaffee, 5 Sekunden', { seconds: 5 }, 5, undefined],
    ['de', 'filme einen Hund', undefined, undefined, undefined],
    ['ja', 'コーヒーの動画、5秒', { seconds: 5 }, 5, undefined],
    ['ja', '猫の動画', undefined, undefined, undefined],
    ['zh', '做一个5秒的咖啡视频', { seconds: 5 }, 5, undefined],
    ['zh', '海浪视频', undefined, undefined, undefined],
    ['hi', '५ सेकंड का कॉफ़ी वीडियो', { seconds: 5 }, 5, undefined],
    ['ru', 'видео с кофе, 5 секунд', { seconds: 5 }, 5, undefined],
    // A language the text reader has no words for: the router's reading carries the numbers.
    [
      'tr',
      'beş saniyelik kahve videosu, dikey',
      { seconds: 5, height: 480, shape: '9:16' },
      5,
      480,
    ],
    ['sw', 'video ya kahawa sekunde kumi', { seconds: 10 }, 10, undefined],
  ];

describe('one filmed scene is one clip of exactly the asked length and size', () => {
  it.each(ONE_CLIP)('%s: %s', async (_language, message, media, seconds, height) => {
    const sent = await run(message, media);

    expect(sent.project).toBeUndefined();
    expect(mockedWrite).not.toHaveBeenCalled();
    expect(sent.clip?.['durationSeconds']).toBe(seconds);
    expect(sent.clip?.['heightPixels']).toBe(height);
    expect(askPlanner.mock.calls[0]?.[0]).toContain('"scenes"');
    expect(askPlanner.mock.calls[0]?.[0]).toContain(message);
  });

  it('sends the shape the router read when the text reader has no word for it', async () => {
    const sent = await run('kahve videosu, dik', { shape: '9:16' });

    expect(sent.clip?.['aspectRatio']).toBe('9:16');
  });

  it('is one clip when the model did not say how many scenes', async () => {
    scenes = undefined;

    const sent = await run('video of a cat', undefined);

    expect(sent.clip).toBeDefined();
    expect(sent.project).toBeUndefined();
  });
});

const PROJECTS: Array<[string, string, Media | undefined, 'one' | 'several']> = [
  ['a story', 'a story about a lost fox', undefined, 'several'],
  ['several scenes, Egyptian', 'فيديو فيه ٣ مشاهد عن رمضان في مصر', undefined, 'several'],
  ['several scenes, French', 'vidéo en trois scènes sur Paris', undefined, 'several'],
  ['a voice over', 'coffee video with a narrator', { voice: true }, 'one'],
  ['music', 'فيديو قهوة مع موسيقى', { music: true }, 'one'],
  ['a drawn look', 'animated video of a cat', { look: 'DRAWN' }, 'one'],
  ['a drawn style', 'neon video of a city', { style: 'neon' }, 'one'],
];

describe('a project is used when more than one plain clip is asked', () => {
  it.each(PROJECTS)('%s', async (_name, message, media, answer) => {
    scenes = answer;

    const sent = await run(message, media);

    expect(sent.project).toBeDefined();
    expect(sent.clip).toBeUndefined();
  });

  it('a look named for filmed footage does not force a project', async () => {
    const sent = await run('a night shot of a city', { look: 'FILMED', style: 'night' });

    expect(sent.project).toBeUndefined();
    expect(sent.clip).toBeDefined();
  });

  it('more seconds than one clip holds: the refused clip becomes a project', async () => {
    clipRefusal = { code: 'VIDEO_LENGTH_NOT_SUPPORTED', message: 'too long for one clip' };
    mockedWrite.mockResolvedValue({
      ok: true,
      storyboard: boardOf(15, 15) as never,
      repaired: false,
    });

    const sent = await run('a 30 second video of the ocean', { seconds: 30 });

    expect(sent.project?.['seconds']).toBe(30);
  });

  it('a clip that is too short is refused in words, never turned into a longer project', async () => {
    clipRefusal = { code: 'VIDEO_LENGTH_NOT_SUPPORTED', message: 'too short' };

    const sent = await run('a 1 second video of the ocean', { seconds: 1 });

    expect(sent.project).toBeUndefined();
    expect(sent.content).toBe('too short');
  });

  it('with projects off a long ask keeps the refusal in words', async () => {
    projectsOn = false;
    clipRefusal = { code: 'VIDEO_LENGTH_NOT_SUPPORTED', message: 'too long for one clip' };

    const sent = await run('a 30 second video of the ocean', { seconds: 30 });

    expect(sent.content).toBe('too long for one clip');
  });
});

describe('a project is as long as the user asked', () => {
  const shotSeconds = (sent: Sent): number[] =>
    (sent.project?.['storyboard'] as { shots: Array<{ seconds: number }> }).shots.map(
      (shot) => shot.seconds,
    );

  it.each([
    [10, [3, 3, 3, 3]],
    [10, [3, 3]],
    [20, [15, 15]],
    [6, [5, 5]],
  ])('%s seconds means %s whatever the writer gave (%j)', async (asked, written) => {
    scenes = 'several';
    mockedWrite.mockResolvedValue({
      ok: true,
      storyboard: boardOf(...written) as never,
      repaired: false,
    });

    const sent = await run('a story in scenes', { seconds: asked });
    const fitted = shotSeconds(sent);
    const floor = written.length * 3;

    expect(fitted.reduce((sum, value) => sum + value, 0)).toBe(Math.max(asked, floor));
    expect(fitted.every((value) => value >= 3 && value <= 15)).toBe(true);
  });

  it('lets the writer use no more shots than the asked length holds', async () => {
    scenes = 'several';

    await run('a story in scenes', { seconds: 7 });

    expect(mockedWrite.mock.calls[0]?.[1].maxShots).toBe(2);
  });

  it.each([
    ['en story', /12 seconds long, not the 10/],
    ['قصة في مشاهد', /12.*10/],
  ])('says so when the scenes cannot be that short: %s', async (message, expected) => {
    scenes = 'several';
    mockedWrite.mockResolvedValue({
      ok: true,
      storyboard: boardOf(3, 3, 3, 3) as never,
      repaired: false,
    });

    const sent = await run(message, { seconds: 10 });

    expect(sent.content).toMatch(expected);
  });
});
