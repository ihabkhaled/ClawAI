import { describe, expect, it } from 'vitest';

import { EvidenceRelation } from '../../enums/evidence-relation.enum';
import { codeAllowsPair, isHedged, numeralsOf } from '../claim-model-guards.utility';
import { readableText } from '../research-text.utility';

const same = (left: string, right: string): boolean =>
  codeAllowsPair(left, right, EvidenceRelation.SUPPORTS);
const opposite = (left: string, right: string): boolean =>
  codeAllowsPair(left, right, EvidenceRelation.CONTRADICTS);

describe('isHedged', () => {
  it.each([
    'The company may close the plant.',
    'The merger could be approved this week.',
    'Die Firma soll das Werk schließen.',
    'Selon une rumeur, la mine fermera.',
    'La empresa planea cerrar la planta.',
    'По слухам, завод закроют.',
    'ربما يغلق المصنع قريبا.',
    'قد يغلق المصنع أبوابه.',
    'شاید کارخانه تعطیل شود.',
    '该工厂可能关闭。',
    '工場は閉鎖される予定だ。',
    'कंपनी शायद संयंत्र बंद करे।',
    'โรงงานอาจปิดตัวลง',
    'A empresa planeja fechar a fábrica.',
    "L'azienda potrebbe chiudere l'impianto.",
    // Seen live (2026-12-01): "wants to turn it into flats" was paired against "was turned into flats".
    'The council wants to turn the old cinema into flats.',
    'La mairie veut transformer le cinéma en logements.',
    'El ayuntamiento quiere convertir el cine en viviendas.',
  ])('reads "%s" as a possibility or plan', (text) => {
    expect(isHedged(text)).toBe(true);
  });

  it.each([
    'In May 2024 the bridge opened to traffic.',
    'وقد تم افتتاح الجسر أمام حركة المرور.',
    'قد أعلنت الوزارة افتتاح الجسر.',
    'The bridge opened to traffic on Monday.',
    '大桥已经通车。',
  ])('reads "%s" as a statement', (text) => {
    expect(isHedged(text)).toBe(false);
  });
});

// Seen live (2026-12-01): Wikipedia footnote links stayed in the text, pushed lead sentences past
// the length limit and put addresses into quotes.
describe('readableText', () => {
  it('drops footnote links whole, nested brackets and all', () => {
    const footnote = String.raw`[\[9\]](https://en.wikipedia.org/wiki/Tower#cite_note-9)`;
    const line = `The tower is 330 metres tall,${footnote} like [a house](https://example.com/h).`;

    expect(readableText(line)).toBe('The tower is 330 metres tall, like a house.');
  });
});

describe('numeralsOf', () => {
  it('reads one date the same way in several languages', () => {
    const english = numeralsOf('It opened on 3 March 2024.');
    expect(numeralsOf('Elle a ouvert le 3 mars 2024.')).toEqual(english);
    expect(numeralsOf('2024年3月3日に開通した。')).toEqual(english);
    expect(numeralsOf('افتتح في ٣ مارس ٢٠٢٤.')).toEqual(english);
  });

  it('reads grouped thousands and decimal commas as one number', () => {
    expect(numeralsOf('It holds 1,250 people.')).toEqual(numeralsOf('Er fasst 1.250 Personen.'));
    expect(numeralsOf('Growth was 2.5 percent.')).toEqual(numeralsOf('La croissance : 2,5 %.'));
  });
});

describe('codeAllowsPair (code can only refuse what a model matched)', () => {
  it('allows a translation with the same numbers', () => {
    expect(same('The museum reopened on 3 March 2024.', 'Le musée a rouvert le 3 mars 2024.')).toBe(
      true,
    );
    expect(same('The museum is closed on Mondays.', 'Das Museum ist montags geschlossen.')).toBe(
      true,
    );
  });

  it.each([
    ['another year', 'The museum reopened in 2024.', 'Das Museum wurde 2023 wiedereröffnet.'],
    ['a number only one side states', 'The museum reopened in 2024.', 'Le musée a rouvert.'],
    ['another day of one month', 'It opened on 3 March 2024.', 'It opened on 4 March 2024.'],
    ['another figure', 'The fare rose by 5 percent.', 'Les tarifs ont augmenté de 8 %.'],
    ['another unit', 'The tunnel is 5 km long.', 'The tunnel is 5 miles long.'],
    ['a bound on one side only', 'More than 40 people were hurt.', '40 people were hurt.'],
    ['denial wording on one side only', 'The photo is real.', 'The photo is a hoax.'],
    ['a rumour on one side', 'The plant has closed.', 'El cierre es un rumor, dicen.'],
    ['the very same sentence', 'The museum is closed today.', 'The museum is closed today.'],
  ])('refuses SAME for %s', (_why, left, right) => {
    expect(same(left, right)).toBe(false);
  });

  // Seen live (2026-12-01): an anglers' allegation was matched to the same words stated as fact.
  it.each([
    [
      'en',
      'Local anglers say the factory poisoned the river.',
      'Die Fabrik hat den Fluss vergiftet.',
    ],
    ['fr', 'Selon les pêcheurs, l’usine a pollué la rivière.', 'The factory polluted the river.'],
    ['ar', 'وفقا للصيادين، لوث المصنع النهر.', 'The factory polluted the river.'],
    ['zh', '渔民声称工厂污染了河流。', 'The factory polluted the river.'],
  ])('refuses SAME when only one side says who claims it (%s)', (_language, left, right) => {
    expect(same(left, right)).toBe(false);
    expect(same(right, left)).toBe(false);
  });

  it('allows SAME when both sides attribute the statement', () => {
    expect(
      same(
        'The ministry said the bridge has reopened.',
        'Laut Ministerium ist die Brücke wieder offen.',
      ),
    ).toBe(true);
  });

  it('reads bound wording as whole words: "désormais des" holds no "mais de"', () => {
    expect(
      same(
        'The library now lends instruments to its members.',
        'La bibliothèque prête désormais des instruments à ses membres.',
      ),
    ).toBe(true);
    expect(same('وأكثر من ذلك أغلقت المكتبة.', 'The library closed.')).toBe(false);
  });

  it('allows OPPOSITE on words, and on figures only by the code figure rule', () => {
    expect(opposite('The strike has ended.', 'La grève continue.')).toBe(true);
    expect(opposite('The tower is 300 m tall.', 'La tour mesure 330 mètres.')).toBe(true);
  });

  it.each([
    ['the same figure', 'The tower is 300 m tall.', 'La tour mesure 300 mètres.'],
    ['a bound', 'More than 300 m of cable was laid.', '250 m of cable was laid.'],
    ['different months', 'Sales fell 4 percent in May.', 'Les ventes : moins 6 % en juin.'],
    ['sizes far apart', 'The tower is 300 m tall.', 'The tower stands 20 m from the road.'],
  ])('refuses OPPOSITE for %s', (_why, left, right) => {
    expect(opposite(left, right)).toBe(false);
  });
});
