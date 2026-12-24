import { settingValues } from '../../settings/setting-values.utility';
import { assembleSettings } from '../../settings/assemble.settings';
import { assembleSpecSchema } from '../assemble-spec.schema';

const clip = { assetId: 'shot-1', keepSound: true };
const valid = {
  shape: '16:9',
  height: 720,
  fps: 30,
  clips: [clip],
  captions: [{ startMs: 0, endMs: 1500, text: 'مرحبا' }],
  fadeMs: 200,
};

describe('assembleSpecSchema', () => {
  it('takes a plain spec and the optional voice and music', () => {
    expect(assembleSpecSchema.safeParse(valid).success).toBe(true);
    const full = { ...valid, voiceAssetId: 'voice', musicAssetId: 'music' };
    expect(assembleSpecSchema.safeParse(full).success).toBe(true);
  });

  it.each<[string, Record<string, unknown>]>([
    ['an unknown shape', { shape: '4:3' }],
    ['an unknown height', { height: 540 }],
    ['an unknown frame rate', { fps: 60 }],
    ['no clips', { clips: [] }],
    ['a field nobody knows', { extra: 1 }],
    ['an asset id that is a path', { clips: [{ assetId: '../x', keepSound: false }] }],
    ['a clip without the sound choice', { clips: [{ assetId: 'a' }] }],
    ['a negative trim', { clips: [{ ...clip, trimStartMs: -1 }] }],
    ['a clip of no length', { clips: [{ ...clip, seconds: 0 }] }],
    ['a caption without text', { captions: [{ startMs: 0, endMs: 10, text: '' }] }],
    ['a fade above the largest an admin may set', { fadeMs: 3001 }],
  ])('refuses %s', (_name, change) => {
    expect(assembleSpecSchema.safeParse({ ...valid, ...change }).success).toBe(false);
  });

  it('holds the clip and caption counts to the largest setting', () => {
    const { settings } = assembleSettings;
    const clips = Array.from({ length: settings.maxClips.max + 1 }, () => clip);
    expect(assembleSpecSchema.safeParse({ ...valid, clips }).success).toBe(false);
    const captions = Array.from({ length: settings.maxCaptions.max + 1 }, () => ({
      startMs: 0,
      endMs: 5,
      text: 'a',
    }));
    expect(assembleSpecSchema.safeParse({ ...valid, captions }).success).toBe(false);
  });
});

describe('assembleSettings', () => {
  it('seeds a sixty second video and keeps a sent value inside its bounds', () => {
    expect(settingValues(assembleSettings).maxOutputSeconds).toBe(60);
    const sent = settingValues(assembleSettings, { 'convert.assemble.maxOutputSeconds': 9999 });
    expect(sent.maxOutputSeconds).toBe(assembleSettings.settings.maxOutputSeconds.max);
  });

  it('is on by default', () => {
    expect(settingValues(assembleSettings).enabled).toBe(true);
  });
});
