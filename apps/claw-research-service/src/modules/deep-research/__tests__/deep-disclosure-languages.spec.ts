import { describe, expect, it } from 'vitest';

import { DeepDisclosureCategory } from '../enums/deep-disclosure-category.enum';
import { findDisclosures, redactDisclosures } from '../utilities/deep-disclosure.utility';

const HEALTH = DeepDisclosureCategory.HEALTH_MONEY;
const SECRET = DeepDisclosureCategory.CONFIDENTIAL;

/** One row per site language: health, money, confidential, and an ordinary question that must pass. */
const LANGUAGES = [
  [
    'en',
    'after my diagnosis',
    'what is my salary worth',
    'this is confidential',
    'history of the salt trade',
  ],
  ['ar', 'ظهر التشخيص أمس', 'راتبي لا يكفي', 'هذه وثيقة سري للغاية', 'تاريخ طريق الحرير'],
  [
    'de',
    'meine Diagnose ist neu',
    'mein Gehalt ist zu niedrig',
    'Diese Notiz ist streng vertraulich',
    'Die Geschichte der Seidenstraße',
  ],
  [
    'es',
    'mi diagnóstico llegó ayer',
    'mi salario no alcanza',
    'este documento es confidencial',
    'la historia de la ruta de la seda',
  ],
  [
    'fr',
    'mon dossier médical complet',
    'mon salaire ne suffit pas',
    'document confidentiel à relire',
    'l’histoire de la route de la soie',
  ],
  [
    'it',
    'la mia diagnosi è arrivata',
    'il mio stipendio non basta',
    'documento riservato e confidenziale',
    'la storia della via della seta',
  ],
  [
    'pt',
    'o meu diagnóstico chegou',
    'o meu salário não chega',
    'este relatório é confidencial',
    'a história da rota da seda',
  ],
  [
    'ru',
    'мой диагноз подтвердился',
    'моей зарплаты не хватает',
    'это конфиденциальный отчёт',
    'история шёлкового пути',
  ],
  [
    'ja',
    '私の診断結果について',
    '私の給料は低いです',
    'これは社外秘の資料です',
    'シルクロードの歴史',
  ],
  ['zh', '我的诊断结果出来了', '我的工资太低了', '这是一份机密文件', '丝绸之路的历史'],
  ['th', 'ผลการวินิจฉัยของฉัน', 'เงินเดือนของฉันน้อย', 'เอกสารนี้เป็นความลับ', 'ประวัติศาสตร์เส้นทางสายไหม'],
  ['hi', 'मेरा मेडिकल रिकॉर्ड देखें', 'मेरा वेतन कम है', 'यह दस्तावेज़ गोपनीय है', 'रेशम मार्ग का इतिहास'],
  ['fa', 'پرونده پزشکی من', 'حقوقم کافی نیست', 'این گزارش محرمانه است', 'تاریخ جاده ابریشم'],
] as const;

const categoriesOf = (text: string): DeepDisclosureCategory[] =>
  findDisclosures([text]).map((found) => found.category);

describe.each(LANGUAGES)('%s', (_language, health, money, confidential, ordinary) => {
  it('finds health words', () => {
    expect(categoriesOf(health)).toContain(HEALTH);
  });

  it('finds money words', () => {
    expect(categoriesOf(money)).toContain(HEALTH);
  });

  it('finds confidential words and can remove them', () => {
    expect(categoriesOf(confidential)).toContain(SECRET);
    expect(categoriesOf(redactDisclosures(confidential))).toEqual([]);
  });

  it('leaves an ordinary question alone', () => {
    expect(categoriesOf(ordinary)).toEqual([]);
  });
});

describe('words inside other words', () => {
  it.each([
    'the Gehaltsklasse-free bakery of Lohnstein',
    'salaryman culture in novels',
    'un desdiagnosticado',
  ])('does not match %s', (text) => {
    expect(categoriesOf(text)).toEqual([]);
  });

  it('stays fast on long hostile text in every script', () => {
    const started = Date.now();
    findDisclosures(['диагно'.repeat(8_000), '诊'.repeat(40_000), 'é'.repeat(40_000)]);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
