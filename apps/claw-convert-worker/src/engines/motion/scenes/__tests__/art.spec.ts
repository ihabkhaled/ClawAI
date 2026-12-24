import { Resvg } from '@resvg/resvg-js';
import { describe, expect, it } from 'vitest';

import { artOf, subjectOf } from '../art.utility';
import { ART_KEYWORDS } from '../art-keywords.constants';
import { drawScene } from '../draw-scene';
import { UNSAFE_SVG } from '../../motion.constants';
import { ArtName } from '../scene.enums';
import type { SceneContext, SceneInput } from '../scene.types';
import { frameOf } from '../scene-layout.utility';

const CONTEXT: SceneContext = { style: 'clean', language: 'en', shape: '16:9', height: 720 };
const scene = (fields: Partial<SceneInput>): SceneInput => ({
  id: 's1',
  seconds: 4,
  kind: 'text',
  ...fields,
});

describe('choosing an illustration', () => {
  it.each([
    ['How Rain Forms', ArtName.RAIN],
    ['Evaporation', ArtName.VAPOR],
    ['رحلة بذرة', ArtName.PLANT],
    ['تحت المطر', ArtName.RAIN],
    ['Die Wolken', ArtName.CLOUD],
    ['Энергия солнца', ArtName.SUN],
    ['海洋と水', ArtName.WATER],
    ['ดวงอาทิตย์', ArtName.SUN],
  ])('reads %s', (heading, name) => {
    expect(artOf(scene({ heading }), undefined)).toBe(name);
  });

  it('matches whole words only', () => {
    expect(artOf(scene({ heading: 'Take care' }), undefined)).not.toBe(ArtName.CAR);
    expect(artOf(scene({ heading: 'السماء' }), undefined)).toBeUndefined();
  });

  it('takes the named icon, ignores an unknown one, and falls back to the subject', () => {
    expect(artOf(scene({ heading: 'Rain', icon: 'gear' }), undefined)).toBe(ArtName.GEAR);
    expect(artOf(scene({ heading: 'Rain', icon: '<svg/>' }), undefined)).toBe(ArtName.RAIN);
    const subject = subjectOf([scene({ heading: 'How rain forms' }), scene({ heading: 'Bye' })]);
    expect(artOf(scene({ heading: 'Bye' }), subject)).toBe(ArtName.RAIN);
  });

  it('has words for every illustration', () => {
    expect([...ART_KEYWORDS.keys()].sort()).toEqual(Object.values(ArtName).sort());
  });
});

describe('a decorated scene', () => {
  it('draws every illustration as well formed, self-contained pieces of even size', () => {
    for (const icon of Object.values(ArtName)) {
      const { art } = drawScene(scene({ heading: 'x', icon }), CONTEXT);
      expect(art.length, icon).toBeGreaterThan(2);
      for (const piece of art) {
        expect(piece.svg).not.toMatch(/<script|href=|url\((?!#)/u);
        expect(() => new Resvg(piece.svg, { font: { loadSystemFonts: false } })).not.toThrow();
        expect(piece.box.width % 2).toBe(0);
        expect(piece.box.height % 2).toBe(0);
      }
    }
  });

  it('keeps the words and the illustration apart, mirrored in right-to-left', () => {
    const { safe } = frameOf(CONTEXT);
    const english = drawScene(scene({ heading: 'Rain', body: 'It falls' }), CONTEXT);
    const arabic = drawScene(scene({ heading: 'المطر', body: 'يسقط' }), {
      ...CONTEXT,
      language: 'ar',
    });
    const card = (drawing: typeof english) => drawing.art[1]?.box;
    expect(card(english)?.x).toBeGreaterThan(safe.x + safe.width / 2);
    expect(card(arabic)?.x).toBeLessThanOrEqual(safe.x);
    const textRight = Math.max(...english.layers.map((l) => l.box.x + l.box.width));
    expect(textRight).toBeLessThanOrEqual(card(english)?.x ?? 0);
  });

  it('leaves charts their whole frame and still moves the background', () => {
    const chart = { labels: ['a', 'b'], values: [1, 2] };
    const drawing = drawScene(scene({ kind: 'chart', heading: 'Rain', chart }), CONTEXT);
    expect(drawing.art).toHaveLength(1);
  });
});

const TALL_ITEMS = Array.from(
  { length: 8 },
  (_unused, index) => `Row ${String(index)}: trade needs a market where people can meet every day`,
);
const SQUARE: SceneContext = { ...CONTEXT, shape: '1:1', height: 480, bottomReserve: 120 };
const LONG_HEADING =
  'Why the biggest coastal cities of the world keep growing even when the water around them rises';

function rowsOf(drawing: ReturnType<typeof drawScene>) {
  return drawing.layers.filter((layer) => layer.id.startsWith('item-'));
}

describe('words come before the illustration', () => {
  it('leaves the illustration out when the rows would not fit beside it', () => {
    const list = scene({ kind: 'list', heading: LONG_HEADING, items: TALL_ITEMS });
    const drawing = drawScene(list, SQUARE);
    expect(drawing.art.map((piece) => piece.motion)).toEqual(['rise']);
  });

  it('never draws one row over another, however little room there is', () => {
    const list = scene({
      kind: 'list',
      heading: LONG_HEADING,
      items: TALL_ITEMS.map((item) => `${item} ${item}`),
    });
    const rows = rowsOf(drawScene(list, { ...SQUARE, bottomReserve: 190 }));
    expect(rows.length).toBeGreaterThan(0);
    for (const [index, row] of rows.entries()) {
      const size = Number(/font-size="([\d.]+)"/u.exec(row.svg)?.[1]);
      expect(row.box.height).toBeGreaterThanOrEqual(size);
      expect(row.box.y).toBeGreaterThanOrEqual(
        (rows[index - 1]?.box.y ?? 0) + (rows[index - 1]?.box.height ?? 0) - 0.5,
      );
    }
  });

  it('keeps it where the words have room', () => {
    const list = scene({ kind: 'list', heading: 'Rain', items: ['It forms', 'It falls'] });
    expect(drawScene(list, CONTEXT).art.length).toBeGreaterThan(2);
  });
});

describe('a word that only looks like a subject', () => {
  it.each([
    ['Sales drop sharply', ArtName.MONEY],
    ['Energy from falling water', ArtName.WATER],
    ['Protein in your breakfast', undefined],
    ['We fired two people', ArtName.PEOPLE],
    ['A rainbow of options', undefined],
    ['ساق الطفل', undefined],
    ['الأوراق النقدية', undefined],
    ['Молодая пара', undefined],
    ['Первая леди', undefined],
    ['日本の基本', undefined],
    ['1月の予定', undefined],
    ['言葉の種類', undefined],
    ['電車の中心', ArtName.CAR],
    ['国家的中心', undefined],
    ['下个星期一月', undefined],
    ['火车和薪水', undefined],
    ['เป่าลูกโป่ง', undefined],
    ['ดาวน์โหลดไฟล์', undefined],
    ['ใบหน้าของคุณ', undefined],
    ['คุณสามารถทำได้', undefined],
    ['水力发电', ArtName.WATER],
    ['ไฟไหม้', ArtName.FIRE],
    ['成长的阶段', ArtName.GROWTH],
  ])('reads %s', (heading, name) => {
    expect(artOf(scene({ heading }), undefined)).toBe(name);
  });

  it('shows the plant for growth inside a video about plants', () => {
    expect(artOf(scene({ heading: 'مراحل النمو' }), ArtName.PLANT)).toBe(ArtName.PLANT);
    expect(artOf(scene({ heading: 'Stages of growth' }), undefined)).toBe(ArtName.GROWTH);
  });
});

describe('a sensitive subject', () => {
  it.each([
    'The war killed thousands of families',
    'Breast cancer screening',
    'Prayer times in Ramadan',
    'God made the world',
    'The election results',
    'أوقات الصلاة في رمضان',
    'ضحايا الحرب من الأطفال',
    'Tausende Tote im Krieg',
    'Miles de muertos en la guerra',
    'La prière à l’église',
    'Le elezioni del governo',
    'Os doentes no hospital',
    'Выборы президента страны',
    'मंदिर में प्रार्थना का समय',
    'وقت نماز',
    '教堂里的人们',
    '戦争の死者と家族',
    'ผู้เสียชีวิตจากสงคราม',
  ])('gets no picture: %s', (heading) => {
    expect(artOf(scene({ heading }), ArtName.PEOPLE)).toBeUndefined();
    expect(subjectOf([scene({ heading: 'Our family' }), scene({ heading })])).toBeUndefined();
    expect(artOf(scene({ heading, icon: 'heart' }), undefined)).toBeUndefined();
  });
});

describe('words that look like markup', () => {
  it('are drawn, not refused', () => {
    const drawing = drawScene(
      scene({ heading: 'CSS url(x.png)', body: '@import and href="a"' }),
      CONTEXT,
    );
    for (const layer of drawing.layers) {
      expect(layer.svg).not.toMatch(UNSAFE_SVG);
    }
  });
});
