import { describe, expect, it } from 'vitest';

import { picturesOf } from '../art-plan.utility';
import { drawScene } from '../draw-scene';
import { ArtName } from '../scene.enums';
import type { SceneContext, SceneInput } from '../scene.types';

const CONTEXT: SceneContext = { style: 'clean', language: 'en', shape: '16:9', height: 720 };

const board = (rows: readonly (readonly [string, string?])[]): SceneInput[] =>
  rows.map(([heading, icon], index) => ({
    id: `s${String(index + 1)}`,
    seconds: 3,
    kind: 'text',
    heading,
    body: heading,
    ...(icon === undefined ? {} : { icon }),
  }));

const SUBJECTS = [
  {
    name: 'bread',
    rows: [
      ['Mixing flour', '🌾'],
      ['Kneading', '👐'],
      ['Into the oven', '🔥'],
    ],
  },
  {
    name: 'honey',
    rows: [
      ['Flowers', '🌼'],
      ['The hive', '🐝'],
      ['A jar of honey', '🍯'],
    ],
  },
  {
    name: 'glass',
    rows: [
      ['Sand', '🏖️'],
      ['Melting', '🔥'],
      ['A bottle', '🍾'],
    ],
  },
  {
    name: 'football',
    rows: [
      ['Kick off', '⚽'],
      ['A goal', '🥅'],
      ['The cup', '🏆'],
    ],
  },
  {
    name: 'trees, in Arabic',
    rows: [
      ['البذرة', '🌰'],
      ['الجذور', '🪴'],
      ['الأغصان', '🌳'],
    ],
  },
] as const;

describe('one picture for each subject', () => {
  it.each(SUBJECTS)('draws each scene its own subject: $name', ({ rows }) => {
    const scenes = board(rows);
    const pictures = picturesOf(scenes);
    expect(scenes.map((scene) => pictures.get(scene.id))).toEqual(rows.map(([, icon]) => icon));
  });

  it('never shows one picture for two subjects, whether it was named or guessed', () => {
    const scenes = board([
      ['Coffee beans'],
      ['Roasting coffee'],
      ['Grinding coffee'],
      ['A cup of coffee', '☕'],
      ['Enjoy your coffee', '☕'],
    ]);
    const shown = [...picturesOf(scenes).values()];
    expect(new Set(shown).size).toBe(shown.length);
  });

  it('shows the words alone rather than the runner-up of a scene that lost its drawing', () => {
    const [first, second] = board([['Coffee'], ['Coffee']]);
    // Another subject: the cup is its strongest drawing and is taken; the sun is only a passing word of it.
    const other = { ...second!, heading: 'Coffee roasting', body: 'coffee in the heat' };
    expect([...picturesOf([first!, other]).keys()]).toEqual(['s1']);
  });

  it('keeps one picture for the same subject told twice', () => {
    const pictures = picturesOf(
      board([
        ['A bee', '🐝'],
        ['A bee', '🐝'],
      ]),
    );
    expect(pictures.get('s2')).toBe('🐝');
  });

  it('prefers the named picture to a word of the heading, and ignores what is not one emoji', () => {
    const [hot, broken] = board([
      ['Brewing hot water', '🫖'],
      ['Rain', '<svg/>'],
    ]);
    const pictures = picturesOf([hot!, broken!]);
    expect(pictures.get('s1')).toBe('🫖');
    expect(pictures.get('s2')).toBe(ArtName.RAIN);
  });

  it('gives a sensitive scene no picture, whatever it names', () => {
    expect(picturesOf(board([['War and its victims', '🎉']])).size).toBe(0);
  });

  it('draws the chosen emoji as a piece of its own, and nothing when none is chosen', () => {
    const [scene] = board([['Flowers', '🌼']]);
    const drawn = drawScene(scene!, { ...CONTEXT, picture: '🌼' });
    expect(drawn.art.map((piece) => piece.glyph)).toContain('🌼');
    const none = drawScene(scene!, { ...CONTEXT, picture: null });
    expect(none.art.some((piece) => piece.glyph !== undefined)).toBe(false);
    expect(none.art).toHaveLength(1);
  });
});
