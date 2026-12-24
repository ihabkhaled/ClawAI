import { MotionChangeCode, MotionShape, MotionStyle } from '../motion.enums';
import type { MotionNormaliseOptions } from '../motion.types';
import { normaliseMotionSpec } from '../motion-normalise.utility';

const options = (extra: Partial<MotionNormaliseOptions> = {}): MotionNormaliseOptions => ({
  totalSeconds: 15,
  shape: MotionShape.Wide,
  height: 720,
  fps: 30,
  language: 'en',
  limits: { maxScenes: 20, maxPictures: 2, maxTextPerScene: 60 },
  ...extra,
});

const codes = (result: { changes: { code: MotionChangeCode }[] }) =>
  result.changes.map((change) => change.code);

const good = () => ({
  scenes: [
    { id: 'a', seconds: 5, kind: 'title', heading: 'Coffee' },
    { id: 'b', seconds: 5, kind: 'text', body: 'It is a drink.' },
    { id: 'c', seconds: 5, kind: 'end', heading: 'Thanks' },
  ],
});

describe('normaliseMotionSpec', () => {
  it('fills defaults for a minimal storyboard', () => {
    const result = normaliseMotionSpec(good(), options());
    expect(result.ok).toBe(true);
    expect(result.spec?.style).toBe(MotionStyle.Clean);
    expect(result.spec?.captions).toBe(true);
    expect(result.spec?.scenes.map((scene) => scene.move)).toEqual(['fade', 'fade', 'fade']);
    expect(result.changes).toEqual([]);
  });

  it('reads JSON from a fenced string', () => {
    const result = normaliseMotionSpec(`\`\`\`json\n${JSON.stringify(good())}\n\`\`\``, options());
    expect(result.ok).toBe(true);
    expect(codes(result)).toContain(MotionChangeCode.Parsed);
  });

  it('refuses text that is not JSON, and huge text', () => {
    expect(normaliseMotionSpec('hello', options()).ok).toBe(false);
    expect(normaliseMotionSpec('x'.repeat(200_001), options()).ok).toBe(false);
    expect(normaliseMotionSpec(null, options()).ok).toBe(false);
    expect(normaliseMotionSpec({ scenes: 'no' }, options()).ok).toBe(false);
  });

  it('drops unknown fields and says so, without echoing them', () => {
    const input = { ...good(), script: 'rm -rf /', ffmpeg: '-i' };
    const result = normaliseMotionSpec(input, options());
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result.changes)).not.toContain('rm -rf');
    expect(
      result.changes.find((c) => c.code === MotionChangeCode.UnknownFieldDropped)?.detail,
    ).toBe('2');
  });

  it('shortens long text at a word', () => {
    const input = good();
    input.scenes[1] = { id: 'b', seconds: 5, kind: 'text', body: 'word '.repeat(50) } as never;
    const result = normaliseMotionSpec(input, options());
    const body = result.spec?.scenes[1]?.body ?? '';
    expect([...body].length).toBeLessThanOrEqual(60);
    expect(codes(result)).toContain(MotionChangeCode.TextShortened);
  });

  it('sums the seconds to the asked length', () => {
    const input = good();
    for (const scene of input.scenes) {
      scene.seconds = 30;
    }
    const result = normaliseMotionSpec(input, options({ totalSeconds: 12 }));
    expect(result.spec?.scenes.reduce((sum, scene) => sum + scene.seconds, 0)).toBe(12);
    expect(codes(result)).toContain(MotionChangeCode.SecondsAdjusted);
  });

  it('drops extra scenes when there are more than seconds, keeping the end card', () => {
    const scenes = Array.from({ length: 6 }, (_, i) => ({
      id: `s${i}`,
      seconds: 1,
      kind: 'text',
      body: `n${i}`,
    }));
    scenes.push({ id: 'end', seconds: 1, kind: 'end', body: 'bye' });
    const result = normaliseMotionSpec({ scenes }, options({ totalSeconds: 4 }));
    expect(result.spec?.scenes).toHaveLength(4);
    expect(result.spec?.scenes.at(-1)?.kind).toBe('end');
  });

  it('fails when the length cannot be reached', () => {
    const result = normaliseMotionSpec(good(), options({ totalSeconds: 600 }));
    expect(result.ok).toBe(false);
    expect(result.problems.length).toBeGreaterThan(0);
  });

  it('enforces the request over the model for shape, size, fps and language', () => {
    const result = normaliseMotionSpec(
      { ...good(), shape: '1:1', height: 1080, fps: 24, language: 'fr' },
      options(),
    );
    expect(result.spec?.shape).toBe('16:9');
    expect(result.spec?.height).toBe(720);
    expect(result.spec?.fps).toBe(30);
    expect(result.spec?.language).toBe('en');
    expect(result.changes.filter((c) => c.code === MotionChangeCode.ValueReplaced)).toHaveLength(4);
  });

  it('keeps a valid style and replaces an invalid one with the requested', () => {
    expect(normaliseMotionSpec({ ...good(), style: 'neon' }, options()).spec?.style).toBe('neon');
    const result = normaliseMotionSpec(
      { ...good(), style: 'rainbow' },
      options({ style: MotionStyle.Paper }),
    );
    expect(result.spec?.style).toBe('paper');
  });

  it('drops assets the caller does not own and downgrades the scene', () => {
    const input = {
      scenes: [{ id: 'p', seconds: 15, kind: 'picture-text', assetId: '../x', heading: 'Hi' }],
      voiceAssetId: 'nope',
    };
    const result = normaliseMotionSpec(input, options({ assetIds: ['img1'] }));
    expect(result.spec?.scenes[0]?.kind).toBe('title');
    expect(result.spec?.scenes[0]?.assetId).toBeUndefined();
    expect(result.spec?.voiceAssetId).toBeUndefined();
    expect(codes(result)).toContain(MotionChangeCode.AssetDropped);
  });

  it('keeps an owned asset', () => {
    const input = { scenes: [{ id: 'p', seconds: 15, kind: 'picture', assetId: 'img1' }] };
    const result = normaliseMotionSpec(input, options({ assetIds: ['img1'] }));
    expect(result.spec?.scenes[0]?.assetId).toBe('img1');
  });

  it('limits pictures', () => {
    const scenes = ['a', 'b', 'c'].map((id) => ({
      id,
      seconds: 5,
      kind: 'picture',
      assetId: 'img1',
      heading: 'h',
    }));
    const result = normaliseMotionSpec({ scenes }, options());
    expect(result.spec?.scenes.filter((scene) => scene.assetId).length).toBe(2);
    expect(result.spec?.scenes[2]?.kind).toBe('title');
  });

  it('repairs a missing kind and drops a scene with nothing in it', () => {
    const input = {
      scenes: [
        { id: 'a', seconds: 5, items: ['x', 'y'] },
        { id: 'b', seconds: 5, kind: 'chart' },
        { id: 'c', seconds: 5, body: 'hello' },
        'junk',
      ],
    };
    const result = normaliseMotionSpec(input, options({ totalSeconds: 10 }));
    expect(result.spec?.scenes.map((scene) => scene.kind)).toEqual(['list', 'text']);
    expect(codes(result)).toEqual(
      expect.arrayContaining([MotionChangeCode.SceneKindRepaired, MotionChangeCode.SceneDropped]),
    );
  });

  it('repairs repeated and bad scene ids', () => {
    const input = {
      scenes: [
        { id: 'a', seconds: 5, kind: 'title', heading: 'x' },
        { id: 'a', seconds: 5, kind: 'title', heading: 'y' },
        { id: 'bad id!', seconds: 5, kind: 'title', heading: 'z' },
      ],
    };
    const result = normaliseMotionSpec(input, options());
    const ids = result.spec?.scenes.map((scene) => scene.id) ?? [];
    expect(new Set(ids).size).toBe(3);
  });

  it('trims lists and repairs a chart', () => {
    const input = {
      scenes: [
        {
          id: 'l',
          seconds: 5,
          kind: 'list',
          items: Array.from({ length: 12 }, (_, i) => `item ${i}`),
        },
        {
          id: 'c',
          seconds: 10,
          kind: 'chart',
          chart: { type: 'PIE', labels: ['a', 'b', 'c'], values: ['1,000', 2, 'x'], extra: 1 },
        },
      ],
    };
    const result = normaliseMotionSpec(input, options());
    expect(result.spec?.scenes[0]?.items).toHaveLength(8);
    expect(result.spec?.scenes[1]?.chart).toEqual({
      type: 'pie',
      labels: ['a', 'b'],
      values: [1000, 2],
    });
    expect(codes(result)).toEqual(
      expect.arrayContaining([MotionChangeCode.ItemsTrimmed, MotionChangeCode.ChartRepaired]),
    );
  });

  it('turns a number value into text', () => {
    const input = {
      scenes: [{ id: 'n', seconds: 15, kind: 'number', value: 85, heading: 'Share' }],
    };
    expect(normaliseMotionSpec(input, options()).spec?.scenes[0]?.value).toBe('85');
  });

  it('caps scenes at the admin limit', () => {
    const scenes = Array.from({ length: 10 }, (_, i) => ({
      id: `s${i}`,
      seconds: 3,
      kind: 'text',
      body: `n${i}`,
    }));
    const result = normaliseMotionSpec(
      { scenes },
      options({ totalSeconds: 30, limits: { maxScenes: 4, maxPictures: 2, maxTextPerScene: 60 } }),
    );
    expect(result.spec?.scenes).toHaveLength(4);
  });

  it('strips control characters from text', () => {
    const input = {
      scenes: [{ id: 't', seconds: 15, kind: 'title', heading: 'Hi\u0000\u202E there' }],
    };
    expect(normaliseMotionSpec(input, options()).spec?.scenes[0]?.heading).toBe('Hi there');
  });

  it('handles Arabic text', () => {
    const input = { scenes: [{ id: 't', seconds: 15, kind: 'title', heading: 'القهوة' }] };
    const result = normaliseMotionSpec(input, options({ language: 'ar' }));
    expect(result.spec?.scenes[0]?.heading).toBe('القهوة');
  });
});
