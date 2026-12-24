import { MotionMove, MotionSceneKind, MotionShape, MotionStyle } from '../motion.enums';
import { motionSpecSchema } from '../motion-spec.schema';

const scene = (extra: Record<string, unknown> = {}) => ({
  id: 's1',
  seconds: 5,
  kind: MotionSceneKind.Title,
  heading: 'Coffee',
  move: MotionMove.Fade,
  ...extra,
});

const spec = (extra: Record<string, unknown> = {}) => ({
  version: 1,
  shape: MotionShape.Wide,
  height: 720,
  fps: 30,
  style: MotionStyle.Clean,
  language: 'en',
  scenes: [scene()],
  captions: true,
  ...extra,
});

describe('motionSpecSchema', () => {
  it('accepts a valid storyboard', () => {
    expect(motionSpecSchema.safeParse(spec()).success).toBe(true);
  });

  it.each([
    ['an unknown top field', spec({ script: 'x' })],
    ['an unknown scene field', spec({ scenes: [scene({ ffmpeg: '-i x' })] })],
    ['a wrong version', spec({ version: 2 })],
    ['a wrong height', spec({ height: 1000 })],
    ['a wrong fps', spec({ fps: 60 })],
    ['no scenes', spec({ scenes: [] })],
    ['a path as asset id', spec({ voiceAssetId: '../../etc/passwd' })],
    ['repeated ids', spec({ scenes: [scene(), scene()] })],
    ['fractional seconds', spec({ scenes: [scene({ seconds: 2.5 })] })],
    ['a title without heading', spec({ scenes: [scene({ heading: undefined })] })],
    ['a picture without asset', spec({ scenes: [scene({ kind: 'picture' })] })],
    ['a bad language', spec({ language: 'en; rm -rf' })],
    [
      'too many scenes',
      spec({ scenes: Array.from({ length: 61 }, (_, i) => scene({ id: `s${i}` })) }),
    ],
  ])('refuses %s', (_name, input) => {
    expect(motionSpecSchema.safeParse(input).success).toBe(false);
  });

  it('refuses a chart whose labels and values differ', () => {
    const chart = { type: 'bar', labels: ['a', 'b', 'c'], values: [1, 2] };
    const input = spec({ scenes: [scene({ kind: 'chart', chart, heading: undefined })] });
    expect(motionSpecSchema.safeParse(input).success).toBe(false);
  });
});
