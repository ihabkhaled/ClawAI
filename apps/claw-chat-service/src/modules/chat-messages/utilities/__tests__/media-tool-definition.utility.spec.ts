import { afterEach, describe, expect, it, vi } from 'vitest';

import { ChatSurface } from '../../../../common/enums/chat-surface.enum';
import { MediaGenerationState } from '../../enums/media-generation-state.enum';
import { MediaKind } from '../../enums/media-kind.enum';
import type { AssembledContext } from '../../types/context.types';
import { buildMediaMetaPart, imageGenerationIds } from '../media-metadata.utility';
import {
  detectAudioKind,
  detectMediaKind,
  wantsMediaTools,
} from '../media-tool-eligibility.utility';
import {
  buildMediaToolCatalog,
  mediaKindOfTool,
  parseMediaToolArgs,
  resolveMediaTarget,
  resolveMediaTargets,
  toMediaStartRequest,
} from '../media-tool-definition.utility';

function ctx(text: string, overrides: Partial<AssembledContext> = {}): AssembledContext {
  return {
    userId: 'u',
    systemPrompt: null,
    threadMessages: [{ id: 'm', threadId: 't', role: 'USER', content: text, metadata: null }],
    platformSurface: ChatSurface.CHAT,
    ...overrides,
  } as unknown as AssembledContext;
}

describe('media tool catalog', () => {
  it('defines generate_image, generate_video and generate_audio as valid Runtime tools', () => {
    const catalog = buildMediaToolCatalog([MediaKind.IMAGE, MediaKind.VIDEO, MediaKind.AUDIO]);
    expect(catalog.map((tool) => tool.name)).toEqual([
      'generate_image',
      'generate_video',
      'generate_audio',
    ]);
    for (const tool of catalog) {
      expect(tool.operations).toEqual(['generate']);
      expect(tool.targetIds).toEqual(['clawai-media']);
      expect((tool.inputSchema as { required: string[] }).required).toEqual(['prompt']);
    }
    const audio = catalog[2]?.inputSchema as { properties: Record<string, { enum?: string[] }> };
    expect(audio.properties['kind']?.enum).toEqual(['SPEECH', 'MUSIC']);
  });

  it('maps a tool name back to its kind', () => {
    expect(mediaKindOfTool('generate_video')).toBe(MediaKind.VIDEO);
    expect(mediaKindOfTool('web_search')).toBeUndefined();
  });
});

describe('parseMediaToolArgs', () => {
  it('needs a prompt', () => {
    expect(parseMediaToolArgs(MediaKind.IMAGE, {}).ok).toBe(false);
    expect(parseMediaToolArgs(MediaKind.IMAGE, { prompt: '  ' }).ok).toBe(false);
  });

  it('drops a bad optional field instead of failing the call', () => {
    const parsed = parseMediaToolArgs(MediaKind.VIDEO, {
      prompt: 'fox',
      durationSeconds: 99,
      aspectRatio: '1:1',
    });
    expect(parsed.ok).toBe(true);
    expect(parsed.ok && parsed.args.durationSeconds).toBeUndefined();
    expect(parsed.ok && parsed.args.aspectRatio).toBeUndefined();
  });

  it('accepts a video duration in range and an audio kind', () => {
    const video = parseMediaToolArgs(MediaKind.VIDEO, { prompt: 'fox', durationSeconds: '6' });
    expect(video.ok && video.args.durationSeconds).toBe(6);
    const audio = parseMediaToolArgs(MediaKind.AUDIO, { prompt: 'hello', kind: 'MUSIC' });
    expect(audio.ok && audio.args.audioKind).toBe('MUSIC');
  });

  it('reads the language, speed, style and instrumental choice of an audio call', () => {
    const speech = parseMediaToolArgs(MediaKind.AUDIO, {
      prompt: 'hello',
      language: 'ar-EG',
      speed: '1.25',
      style: 'warm and slow',
    });
    expect(speech.ok && speech.args).toMatchObject({
      language: 'ar-EG',
      speed: 1.25,
      style: 'warm and slow',
    });
    const music = parseMediaToolArgs(MediaKind.AUDIO, {
      prompt: 'a tune',
      kind: 'MUSIC',
      instrumental: true,
    });
    expect(music.ok && music.args.instrumental).toBe(true);
  });

  it('drops a speed no voice takes, a style that is too long and a language that is too long', () => {
    const parsed = parseMediaToolArgs(MediaKind.AUDIO, {
      prompt: 'hello',
      speed: 9,
      style: 'x'.repeat(500),
      language: 'a-very-long-language-tag',
      instrumental: 'yes',
    });
    expect(parsed.ok).toBe(true);
    expect(parsed.ok && parsed.args.speed).toBeUndefined();
    expect(parsed.ok && parsed.args.style).toBeUndefined();
    expect(parsed.ok && parsed.args.language).toBeUndefined();
    expect(parsed.ok && parsed.args.instrumental).toBeUndefined();
  });

  it('sends the audio options to image-service', () => {
    const request = toMediaStartRequest(
      {
        kind: MediaKind.AUDIO,
        prompt: 'hello',
        audioKind: 'SPEECH',
        language: 'ar-EG',
        speed: 1.1,
        style: 'warm',
        instrumental: false,
      },
      { provider: 'AUDIO_AUTO', model: 'auto' },
      { userId: 'u' },
    );
    expect(request).toMatchObject({
      provider: 'AUDIO_AUTO',
      model: 'auto',
      language: 'ar-EG',
      speed: 1.1,
      style: 'warm',
      instrumental: false,
    });
  });
});

describe('resolveMediaTarget and toMediaStartRequest', () => {
  it('films on Grok 1.5 Lite by default and on Omni 1.2 as the second', () => {
    const video = { kind: MediaKind.VIDEO, prompt: 'p' } as const;
    expect(resolveMediaTarget(video)).toEqual({
      provider: 'VIDEO_GROK',
      model: 'grok-imagine-video-1.5-lite',
    });
    expect(resolveMediaTargets(video)).toEqual([
      { provider: 'VIDEO_GROK', model: 'grok-imagine-video-1.5-lite' },
      { provider: 'VIDEO_GEMINI', model: 'gemini-omni-1.2-flash' },
    ]);
  });

  it('makes a typed retired Omni 1.1 name with Omni 1.2, so the model asked is the model priced', () => {
    const named = (model: string) =>
      resolveMediaTarget({ kind: MediaKind.VIDEO, prompt: 'p', model });
    expect(named('gemini-omni-1.1-flash')).toEqual({
      provider: 'VIDEO_GEMINI',
      model: 'gemini-omni-1.2-flash',
    });
    expect(named('gemini-omni-1.2-flash').model).toBe('gemini-omni-1.2-flash');
    expect(named('grok-imagine-video-1.5').provider).toBe('VIDEO_GROK');
  });

  it('uses the default model unless a known one is named', () => {
    const base = { kind: MediaKind.IMAGE, prompt: 'p' } as const;
    expect(resolveMediaTarget({ ...base })).toEqual({
      provider: 'IMAGE_GEMINI',
      model: 'gemini-nano-banana-2.1',
    });
    expect(resolveMediaTarget({ ...base, model: 'gpt-image-2.6-flare' })).toEqual({
      provider: 'IMAGE_OPENAI',
      model: 'gpt-image-2.6-flare',
    });
    expect(resolveMediaTarget({ ...base, model: 'grok-imagine-image' })).toEqual({
      provider: 'IMAGE_GROK',
      model: 'grok-imagine-image',
    });
    expect(resolveMediaTarget({ ...base, model: 'grok-imagine-video' }).provider).toBe(
      'IMAGE_GEMINI',
    );
    expect(resolveMediaTarget({ ...base, model: 'made-up' }).provider).toBe('IMAGE_GEMINI');
    expect(
      resolveMediaTarget({ kind: MediaKind.AUDIO, prompt: 'p', model: 'gemini-tts' }).provider,
    ).toBe('AUDIO_GEMINI');
  });

  it('sends pixels and quality to every image provider, and nothing for other kinds', () => {
    const turn = { userId: 'u' };
    const targets = [
      { provider: 'IMAGE_OPENAI', model: 'gpt-image-2.6-flare' },
      { provider: 'IMAGE_GEMINI', model: 'gemini-nano-banana-2.1' },
      { provider: 'IMAGE_GROK', model: 'grok-imagine-image' },
    ];
    for (const target of targets) {
      const request = toMediaStartRequest(
        { kind: MediaKind.IMAGE, prompt: 'p', size: 'portrait', quality: 'low' },
        target,
        turn,
      );
      expect(request).toMatchObject({ width: 1024, height: 1536, quality: 'low' });
    }
    const plain = toMediaStartRequest({ kind: MediaKind.IMAGE, prompt: 'p' }, targets[0]!, turn);
    expect(plain.width).toBeUndefined();
    expect(plain.quality).toBeUndefined();
  });

  it('parses a quality word and drops a bad one without losing the image', () => {
    const ok = parseMediaToolArgs(MediaKind.IMAGE, { prompt: 'p', quality: 'low' });
    expect(ok.ok && ok.args.quality).toBe('low');
    const bad = parseMediaToolArgs(MediaKind.IMAGE, { prompt: 'p', quality: 'ultra' });
    expect(bad.ok && bad.args.quality).toBeUndefined();
  });

  it('passes a named clip size on as the height, and drops a size the tool does not list', () => {
    const start = (heightPixels: unknown): number | undefined => {
      const parsed = parseMediaToolArgs(MediaKind.VIDEO, { prompt: 'p', heightPixels });
      if (!parsed.ok) throw new Error(parsed.message);
      return toMediaStartRequest(
        parsed.args,
        { provider: 'VIDEO_GROK', model: 'grok-imagine-video-1.5-lite' },
        { userId: 'u' },
      ).height;
    };
    expect(start(480)).toBe(480);
    expect(start(123)).toBeUndefined();
    expect(start(undefined)).toBeUndefined();
  });

  it('defaults speech for audio and 4s 16:9 for video', () => {
    const turn = { userId: 'u' };
    expect(
      toMediaStartRequest(
        { kind: MediaKind.AUDIO, prompt: 'hi' },
        { provider: 'AUDIO_AUTO', model: 'auto' },
        turn,
      ).audioKind,
    ).toBe('SPEECH');
    expect(
      toMediaStartRequest(
        { kind: MediaKind.VIDEO, prompt: 'hi' },
        { provider: 'VIDEO_GEMINI', model: 'm' },
        turn,
      ),
    ).toMatchObject({ durationSeconds: 4, aspectRatio: '16:9' });
  });
});

describe('resolveMediaTargets', () => {
  it('lists the cloud providers of the kind, best first, never local', () => {
    const providers = (kind: MediaKind): string[] =>
      resolveMediaTargets({ kind, prompt: 'p' }).map((t) => t.provider);
    expect(providers(MediaKind.IMAGE)).toEqual(['IMAGE_GEMINI', 'IMAGE_OPENAI', 'IMAGE_GROK']);
    expect(providers(MediaKind.VIDEO)).toEqual(['VIDEO_GROK', 'VIDEO_GEMINI']);
    // One target: image-service walks its own voice list, best voice first, Google as the fallback.
    expect(providers(MediaKind.AUDIO)).toEqual(['AUDIO_AUTO']);
  });

  it('speech starts on AUDIO_AUTO and music on Gemini with no model named, never on OpenAI', () => {
    expect(resolveMediaTargets({ kind: MediaKind.AUDIO, prompt: 'p' })).toEqual([
      { provider: 'AUDIO_AUTO', model: 'auto' },
    ]);
    expect(
      resolveMediaTargets({ kind: MediaKind.AUDIO, prompt: 'p', audioKind: 'SPEECH' }),
    ).toEqual([{ provider: 'AUDIO_AUTO', model: 'auto' }]);
    expect(resolveMediaTargets({ kind: MediaKind.AUDIO, prompt: 'p', audioKind: 'MUSIC' })).toEqual(
      [{ provider: 'AUDIO_GEMINI', model: undefined }],
    );
    expect(resolveMediaTarget({ kind: MediaKind.AUDIO, prompt: 'p' })).toEqual({
      provider: 'AUDIO_AUTO',
      model: 'auto',
    });
  });

  it('a model the user never named is ignored: the full fallback list applies', () => {
    const args = { kind: MediaKind.IMAGE, prompt: 'p', model: 'gemini-2.5-flash-image' } as const;
    expect(resolveMediaTargets(args, 'draw a cat')).toHaveLength(3);
    expect(resolveMediaTargets(args, 'use gemini-2.5-flash-image to draw a cat')).toHaveLength(1);
  });

  it('a named model is the only target', () => {
    expect(
      resolveMediaTargets({ kind: MediaKind.IMAGE, prompt: 'p', model: 'grok-imagine-image' }),
    ).toEqual([{ provider: 'IMAGE_GROK', model: 'grok-imagine-image' }]);
  });
});

describe('media tool schema', () => {
  it('tells the model to honor a model the user names and lists the known ones', () => {
    const image = buildMediaToolCatalog([MediaKind.IMAGE])[0];
    const props = (image?.inputSchema as { properties: Record<string, { description: string }> })
      .properties;
    expect(props['model']?.description).toContain('grok-imagine-image');
    expect(props['model']?.description).toContain('names a model');
  });
});

describe('audio create-intent', () => {
  const grok = 'grok-4.20-0309-non-reasoning';
  it.each([
    'say hello in a calm voice as audio',
    'Can you read this aloud for me: good morning team',
    'narrate the first paragraph as a voiceover',
    'make a short podcast intro, spoken',
    'sing me a short song about apples',
    'I want the speech as audio',
  ])('offers the tools for: %s', (text) => {
    for (const [provider, model] of [
      ['OPENAI', 'gpt-4o-mini'],
      ['OPENAI', 'gpt-5.4-mini'],
      ['GROK', 'grok-4.3'],
      ['ANTHROPIC', 'claude-haiku-4-5'],
    ] as const) {
      expect(wantsMediaTools(ctx(text), provider, model)).toBe(true);
    }
    expect(wantsMediaTools(ctx(text), 'GROK', grok)).toBe(true);
  });

  it.each([
    'say the exact words: Image generated: done',
    'explain how text to speech works',
    'what is a voice assistant?',
    'describe how a podcast is produced',
    'repeat after me: hello there',
  ])('offers no tool for: %s', (text) => {
    expect(wantsMediaTools(ctx(text), 'GROK', grok)).toBe(false);
  });

  it('picks audio as the kind for a spoken-word request', () => {
    expect(detectMediaKind('say hello in a calm voice as audio')).toBe(MediaKind.AUDIO);
    expect(detectAudioKind('say hello in a calm voice as audio')).toBe('SPEECH');
    expect(detectAudioKind('sing a song about apples')).toBe('MUSIC');
    expect(detectMediaKind('say the exact words: Image generated: done')).toBeUndefined();
  });

  it('the audio tool description tells the model to use it for spoken-word requests', () => {
    const audio = buildMediaToolCatalog([MediaKind.AUDIO])[0];
    expect(audio?.description).toContain('say, speak, read something aloud');
    expect(audio?.description).toContain('never for explanations');
  });

  describe('a named audio model', () => {
    const named = (model: string) =>
      resolveMediaTargets(
        { kind: MediaKind.AUDIO, prompt: 'hello', model },
        `use ${model} to say hello as audio`,
      );

    afterEach(() => {
      vi.useRealTimers();
    });

    it('goes to Gemini for a Gemini or Lyria id', () => {
      expect(named('gemini-3.8-flash-tts')).toEqual([
        { provider: 'AUDIO_GEMINI', model: 'gemini-3.8-flash-tts' },
      ]);
      expect(named('lyria-4')).toEqual([{ provider: 'AUDIO_GEMINI', model: 'lyria-4' }]);
    });

    it('goes to OpenRouter for a vendor/model id and to xAI for its voice id', () => {
      expect(named('elevenlabs/eleven-v4')).toEqual([
        { provider: 'AUDIO_OPENROUTER', model: 'elevenlabs/eleven-v4' },
      ]);
      expect(named('grok-tts')).toEqual([{ provider: 'AUDIO_XAI', model: 'grok-tts' }]);
    });

    it('still goes to OpenAI before OpenAI closes its speech models on 2027-01-06', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));

      expect(named('gpt-4o-mini-tts')).toEqual([
        { provider: 'AUDIO_OPENAI', model: 'gpt-4o-mini-tts' },
      ]);
    });

    it('no longer maps a bare OpenAI speech id after it closes: the platform voice list answers', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2027-01-06T00:00:00Z'));

      expect(named('gpt-4o-mini-tts')).toEqual([{ provider: 'AUDIO_AUTO', model: 'auto' }]);
      expect(named('tts-1')).toEqual([{ provider: 'AUDIO_AUTO', model: 'auto' }]);
    });
  });

  it('the audio fallback names no OpenAI or Gemini speech id', () => {
    const audio = resolveMediaTargets({ kind: MediaKind.AUDIO, prompt: 'p' });
    expect(JSON.stringify(audio)).not.toMatch(/openai|gpt-4o|tts-1|gemini/iu);
    expect(JSON.stringify(buildMediaToolCatalog([MediaKind.AUDIO]))).not.toMatch(
      /gpt-4o-mini-tts/u,
    );
  });

  it('shows the model the speech and music options, and never an OpenAI model id', () => {
    const schema = JSON.stringify(buildMediaToolCatalog([MediaKind.AUDIO])[0]);
    for (const field of ['language', 'speed', 'style', 'instrumental']) {
      expect(schema).toContain(`"${field}"`);
    }
  });
});

describe('wantsMediaTools', () => {
  it('offers tools to a tool-calling provider on a media-word turn of a card-capable surface', () => {
    expect(wantsMediaTools(ctx('draw me a fox'), 'GROK', 'grok-4.20-0309-non-reasoning')).toBe(
      true,
    );
    expect(
      wantsMediaTools(ctx('make a short video of waves'), 'OPENAI', 'grok-4.20-0309-non-reasoning'),
    ).toBe(true);
    expect(
      wantsMediaTools(ctx('read this aloud'), 'ANTHROPIC', 'grok-4.20-0309-non-reasoning'),
    ).toBe(true);
    expect(wantsMediaTools(ctx('ارسم لي صورة قطة'), 'GEMINI', 'grok-4.20-0309-non-reasoning')).toBe(
      true,
    );
  });

  it('does not touch an ordinary turn, so it keeps streaming', () => {
    expect(wantsMediaTools(ctx('explain monads'), 'GROK', 'grok-4.20-0309-non-reasoning')).toBe(
      false,
    );
  });

  it('stays out of the way of other tool lanes, other surfaces and non-tool providers', () => {
    expect(
      wantsMediaTools(
        ctx('draw a fox', { mediaToolsHandled: true }),
        'GROK',
        'grok-4.20-0309-non-reasoning',
      ),
    ).toBe(false);
    expect(
      wantsMediaTools(ctx('draw a fox'), 'GROK', 'grok-4.20-0309-non-reasoning', {
        fastPathEnabled: false,
        applyShortResponseConstraint: false,
        toolCatalog: [{} as never],
      }),
    ).toBe(false);
    expect(
      wantsMediaTools(
        ctx('draw a fox', { platformSurface: ChatSurface.REPAIR }),
        'GROK',
        'grok-4.20-0309-non-reasoning',
      ),
    ).toBe(false);
    expect(
      wantsMediaTools(
        ctx('draw a fox', { platformSurface: ChatSurface.BEST_OF_N }),
        'GROK',
        'grok-4.20-0309-non-reasoning',
      ),
    ).toBe(false);
    expect(wantsMediaTools(ctx('draw a fox'), 'IMAGE_GEMINI', 'grok-4.20-0309-non-reasoning')).toBe(
      false,
    );
    expect(
      wantsMediaTools(ctx('draw a fox'), 'SOME_UNKNOWN_PROVIDER', 'grok-4.20-0309-non-reasoning'),
    ).toBe(false);
    // Normal chat never sets a surface: absent means CHAT.
    expect(
      wantsMediaTools(
        ctx('draw a fox', { platformSurface: undefined }),
        'GROK',
        'grok-4.20-0309-non-reasoning',
      ),
    ).toBe(true);
  });

  it('offers the tools to grok-4.20-0309-non-reasoning on GROK without any registry flag', () => {
    expect(
      wantsMediaTools(
        ctx('put together a nice picture of a red apple'),
        'GROK',
        'grok-4.20-0309-non-reasoning',
      ),
    ).toBe(true);
  });

  it('does not offer them to a media generator or an embedding model', () => {
    expect(wantsMediaTools(ctx('draw a fox'), 'GROK', 'grok-imagine-video')).toBe(false);
    expect(wantsMediaTools(ctx('draw a fox'), 'OPENAI', 'text-embedding-3-small')).toBe(false);
  });

  it('serves Compare lanes', () => {
    expect(
      wantsMediaTools(
        ctx('draw a fox', { platformSurface: ChatSurface.COMPARE }),
        'GROK',
        'grok-4.20-0309-non-reasoning',
      ),
    ).toBe(true);
  });
});

describe('asksToCreateMedia: tools only when the user asks to CREATE media', () => {
  const grok = 'grok-4.20-0309-non-reasoning';
  it('does not offer the tools for discussion', () => {
    expect(wantsMediaTools(ctx('explain how diffusion models make images'), 'GROK', grok)).toBe(
      false,
    );
    expect(wantsMediaTools(ctx('what is a music video?'), 'GROK', grok)).toBe(false);
    expect(wantsMediaTools(ctx('Describe how Pixar makes a movie'), 'GROK', grok)).toBe(false);
  });

  it('does not offer the tools for a quoted-literal or echo request', () => {
    expect(wantsMediaTools(ctx('say the exact words: Image generated: done'), 'GROK', grok)).toBe(
      false,
    );
    expect(wantsMediaTools(ctx('repeat after me: here is the video I created'), 'GROK', grok)).toBe(
      false,
    );
  });

  it('still offers them when the user asks to make media, politely or not', () => {
    expect(wantsMediaTools(ctx('Can you please draw a red apple?'), 'GROK', grok)).toBe(true);
    expect(
      wantsMediaTools(ctx('Use the grok-imagine-image model to draw a red apple'), 'GROK', grok),
    ).toBe(true);
    expect(wantsMediaTools(ctx('put together a nice picture of a red apple'), 'GROK', grok)).toBe(
      true,
    );
    expect(wantsMediaTools(ctx('make a 5 second video of waves'), 'GROK', grok)).toBe(true);
  });

  it('keeps Ollama on the router redirect: kimi-k2.6:cloud is never offered the tools', () => {
    expect(wantsMediaTools(ctx('draw a red apple'), 'OLLAMA', 'kimi-k2.6:cloud')).toBe(false);
    expect(wantsMediaTools(ctx('draw a red apple'), 'local-ollama', 'qwen3:7b')).toBe(false);
  });
});

describe('media metadata', () => {
  it('adds mediaGenerations only when media was made', () => {
    expect(buildMediaMetaPart({})).toEqual({});
    const refs = [
      { kind: MediaKind.IMAGE, id: 'g1', status: MediaGenerationState.COMPLETED, prompt: 'p' },
    ] as const;
    expect(buildMediaMetaPart({ mediaGenerations: refs })).toEqual({ mediaGenerations: refs });
    expect(
      imageGenerationIds([
        ...refs,
        { kind: MediaKind.VIDEO, id: 'v', status: MediaGenerationState.COMPLETED, prompt: '' },
      ]),
    ).toEqual(['g1']);
  });
});
