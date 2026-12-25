import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { httpRequest } from '../../../../common/utilities';
import { writeStoryboard } from '../../../video-director';
import { MEDIA_TOOL_NAME } from '../../constants/media-tools.constants';
import { MediaKind } from '../../enums/media-kind.enum';
import type { AccessControlService } from '../../services/access-control.service';
import type { AssembledContext } from '../../types/context.types';
import type { LlmResponse } from '../../types/execution.types';
import type { MediaToolLoopArgs } from '../../types/media-tools.types';
import { MediaToolLoopManager } from '../media-tool-loop.manager';
import { VideoProjectDispatchManager } from '../video-project-dispatch.manager';

const gateway = vi.hoisted(() => ({
  startMedia: vi.fn(),
  awaitMedia: vi.fn(),
  cancelMedia: vi.fn(),
}));
vi.mock('../../utilities/media-gateway.utility', () => gateway);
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

let projectsOn: boolean;
let projectAnswer: Record<string, unknown>;

/** One turn on a tool-calling chat model: it calls generate_video with `toolArgs`, then writes a reply. */
async function run(
  text: string,
  media: Record<string, unknown> | undefined,
  ...toolArgs: Array<Record<string, unknown>>
) {
  return runDirected(undefined, text, media, ...toolArgs);
}

async function runDirected(
  directorModel: MediaToolLoopArgs['directorModel'],
  text: string,
  media: Record<string, unknown> | undefined,
  ...toolArgs: Array<Record<string, unknown>>
) {
  const manager = new MediaToolLoopManager(
    { hasPlanFeatureFor: vi.fn().mockResolvedValue(true) } as unknown as AccessControlService,
    undefined,
    undefined,
    undefined,
    undefined,
    new VideoProjectDispatchManager({ askPlanner: vi.fn() } as never),
  );
  const name = MEDIA_TOOL_NAME.get(MediaKind.VIDEO) ?? '';
  const calls = toolArgs.map((args, index) => ({
    callId: `c${String(index)}`,
    nativeName: name,
    toolName: name,
    toolVersion: '1',
    operation: 'generate',
    targetId: 'clawai-media',
    arguments: args,
  }));
  const answers = [
    { content: '', provider: 'GROK', model: 'grok-4', toolCalls: calls },
    { content: 'Done.', provider: 'GROK', model: 'grok-4' },
  ] as unknown as LlmResponse[];
  const rounds: unknown[] = [];
  const result = await manager.run({
    context: {
      userId: 'user-1',
      systemPrompt: null,
      threadMessages: [{ id: 'm1', threadId: 't1', role: 'USER', content: text, metadata: null }],
      memories: [],
      contextPackItems: [],
      fileContents: [],
      workspaceCitations: [],
      turnIntent: {
        kind: 'VIDEO',
        source: 'MODEL',
        confidence: 0.9,
        ...(media === undefined ? {} : { media }),
      },
    } as unknown as AssembledContext,
    executionOptions: undefined,
    ...(directorModel === undefined ? {} : { directorModel }),
    callModel: (round) => {
      rounds.push(round.context.toolTurns);
      return Promise.resolve(answers.shift() as LlmResponse);
    },
    planRefusal: () => ({ content: 'upgrade', provider: 'GROK', model: 'grok-4' }) as LlmResponse,
  });
  const projects = mockedHttp.mock.calls.filter(([call]) =>
    call.url.endsWith('/internal/video-projects'),
  );
  return { result, rounds, projects, clips: gateway.startMedia.mock.calls.map(([clip]) => clip) };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(AppConfig, 'get').mockReturnValue({
    IMAGE_SERVICE_URL: 'http://image.test',
  } as unknown as ReturnType<typeof AppConfig.get>);
  projectsOn = true;
  projectAnswer = { projectId: 'proj-1' };
  gateway.startMedia.mockResolvedValue({
    ok: true,
    id: 'gen-1',
    provider: 'VIDEO_GROK',
    model: 'grok-imagine-video-1.5-lite',
  });
  gateway.awaitMedia.mockResolvedValue({ state: 'completed', snapshot: { id: 'gen-1' } });
  mockedWrite.mockResolvedValue({
    ok: true,
    storyboard: { kind: 'filmed', shots: [{ id: 's1', seconds: 5 }] } as never,
    repaired: false,
  });
  mockedHttp.mockImplementation((async (call: { url: string }) => {
    if (call.url.includes('/director-limits')) {
      return { ok: true, status: 200, data: { ...LIMITS, enabled: projectsOn } };
    }
    return call.url.endsWith('/preflight')
      ? { ok: true, status: 200, data: { ownWriter: true } }
      : { ok: true, status: 201, data: projectAnswer };
  }) as never);
});

describe('generate_video: one scene is one clip of exactly what the user asked', () => {
  it.each([
    ['the model copied it', '5 seconds, 480p: coffee', { durationSeconds: 5, heightPixels: 480 }],
    ['the model left it out', 'make a 5 second 480p video of coffee', {}],
    ['the model got it wrong', 'فيديو ٥ ثواني 480p لكوباية قهوة', { durationSeconds: 8 }],
  ])('%s', async (_name, text, args) => {
    const { clips, projects } = await run(text, undefined, { prompt: 'coffee', ...args });

    expect(projects).toHaveLength(0);
    expect(clips).toHaveLength(1);
    expect(clips[0]).toMatchObject({ durationSeconds: 5, height: 480 });
  });

  it('keeps 10 seconds, which the tool schema cannot carry', async () => {
    const { clips } = await run('a 10 second video of the sea', undefined, {
      prompt: 'sea',
      durationSeconds: 10,
    });

    expect(clips[0]).toMatchObject({ durationSeconds: 10 });
  });

  it('takes the numbers and the shape the router read in a language with no word list', async () => {
    const { clips } = await run(
      'beş saniyelik kahve videosu, dikey',
      { seconds: 5, height: 480, shape: '9:16' },
      { prompt: 'coffee' },
    );

    expect(clips[0]).toMatchObject({ durationSeconds: 5, height: 480, aspectRatio: '9:16' });
  });
});

describe('generate_video: a drawn or several-scene request becomes a project', () => {
  it.each([
    ['drawn', 'animated video of a cat', { look: 'DRAWN' }, {}],
    ['voice over', 'coffee video with a narrator', { voice: true }, {}],
    ['several scenes', 'a story about a lost fox', undefined, { scenes: 'several' }],
    ['longer than any clip', 'a 30 second video of the sea', undefined, {}],
  ])('%s', async (_name, text, media, args) => {
    const { clips, projects, result, rounds } = await run(text, media, {
      prompt: 'x',
      ...args,
    });

    expect(clips).toHaveLength(0);
    expect(projects).toHaveLength(1);
    expect(result.mediaGenerations).toEqual([
      expect.objectContaining({ kind: 'videoProject', id: 'proj-1' }),
    ]);
    expect(JSON.stringify(rounds[1])).toContain('Your video is planned');
  });

  it('makes one project when the model calls once per scene', async () => {
    const scene = { prompt: 'x', scenes: 'several' };
    const { clips, projects, result } = await run('a story in two scenes', undefined, scene, scene);

    expect(clips).toHaveLength(0);
    expect(projects).toHaveLength(1);
    expect(result.mediaGenerations).toHaveLength(1);
  });

  it('has the picked chat model write the storyboard, the admin planner only without one', async () => {
    mockedWrite.mockImplementation(async (_request, _limits, complete) => {
      await complete({ system: 's', user: 'u', maxOutputTokens: 10 });
      return { ok: true, storyboard: { kind: 'filmed', shots: [] } as never, repaired: false };
    });
    const directorModel = vi.fn().mockResolvedValue('a storyboard');

    await runDirected(directorModel, 'a story', undefined, { prompt: 'x', scenes: 'several' });

    expect(directorModel).toHaveBeenCalledTimes(1);
  });

  it('gives the model the refusal sentence and no card when the project cannot be made', async () => {
    projectAnswer = { refusal: { code: 'NO_CREDIT', textKey: 'x', params: {} } };

    const { clips, result, rounds } = await run('a story', undefined, {
      prompt: 'x',
      scenes: 'several',
    });

    expect(clips).toHaveLength(0);
    expect(result.mediaGenerations).toBeUndefined();
    expect(JSON.stringify(rounds[1])).toContain('needs credit');
  });

  it('makes the clip when projects are off', async () => {
    projectsOn = false;

    const { clips } = await run('a story', undefined, { prompt: 'x', scenes: 'several' });

    expect(clips).toHaveLength(1);
  });

  it('tells the model to say how many scenes are asked', async () => {
    const { MEDIA_TOOL_INPUT_SCHEMA } = await import('../../constants/media-tools.constants');

    expect(MEDIA_TOOL_INPUT_SCHEMA.get(MediaKind.VIDEO)).toHaveProperty('properties.scenes.enum', [
      'one',
      'several',
    ]);
  });
});
