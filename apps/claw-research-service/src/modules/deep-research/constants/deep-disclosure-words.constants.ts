import { DeepDisclosureCategory } from '../enums/deep-disclosure-category.enum';

import type { DeepDisclosurePattern } from '../types/deep-disclosure.types';

/**
 * Health, money and confidential words in the 13 site languages. `\b` only knows ASCII letters, so a script with
 * spaces is bounded by "no letter or mark on either side"; Arabic and Persian (attached prefixes), Hindi, Japanese,
 * Chinese and Thai (no spaces) are matched anywhere. Every repetition is bounded.
 */
const HEALTH_MONEY_SPACED = [
  // en
  'diagnos(?:is|ed)',
  'medical records?',
  'prescription',
  'salary',
  'bank account',
  'tax return',
  // de
  'diagnosen?',
  'krankenakte',
  'patientenakte',
  'arztrezept',
  'gehalt',
  'gehaltsabrechnung',
  'bankkonto',
  'steuererklärung',
  // es
  'diagnóstico',
  'historial médico',
  'receta médica',
  'salario',
  'sueldo',
  'cuenta bancaria',
  'declaración de (?:la )?renta',
  // fr
  'diagnostic',
  'dossier médical',
  'ordonnance médicale',
  'salaire',
  'compte bancaire',
  'déclaration de revenus',
  // it
  'diagnosi',
  'cartella clinica',
  'ricetta medica',
  'stipendio',
  'conto (?:in banca|corrente|bancario)',
  'dichiarazione dei redditi',
  // pt
  'registo médico',
  'prontuário médico',
  'receita médica',
  'salário',
  'conta bancária',
  'declaração de imposto',
  // ru
  'диагноз\\p{L}{0,3}',
  'медицинск\\p{L}{1,3} карт\\p{L}{0,3}',
  'зарплат\\p{L}{1,3}',
  'банковск\\p{L}{2,3} сч[её]т\\p{L}{0,3}',
  'налогов\\p{L}{2,3} деклараци\\p{L}{1,3}',
];

const HEALTH_MONEY_ANYWHERE = [
  // ar
  'التشخيص',
  'السجل الطبي',
  'وصفة طبية',
  'راتبي',
  'حسابي البنكي',
  'الإقرار الضريبي',
  // fa
  'تشخیص پزشک',
  'پرونده پزشکی',
  'نسخه پزشک',
  'حقوقم',
  'فیش حقوقی',
  'حساب بانکی',
  'اظهارنامه مالیاتی',
  // hi
  'निदान',
  'मेडिकल रिकॉर्ड',
  'वेतन',
  'तनख्वाह',
  'बैंक खाता',
  'आयकर रिटर्न',
  // ja
  '診断',
  'カルテ',
  '処方箋',
  '給与',
  '給料',
  '年収',
  '銀行口座',
  '確定申告',
  // zh
  '诊断',
  '病历',
  '处方',
  '工资',
  '薪水',
  '银行账户',
  '纳税申报',
  // th
  'วินิจฉัย',
  'เวชระเบียน',
  'ใบสั่งยา',
  'เงินเดือน',
  'บัญชีธนาคาร',
  'ภาษีเงินได้',
];

const CONFIDENTIAL_SPACED = [
  // en
  'confidential',
  'do not share',
  'internal use only',
  'trade secret',
  'under nda',
  // de
  '(?:streng )?vertraulich',
  'nur für den internen gebrauch',
  'geschäftsgeheimnis',
  // es
  'confidencial',
  'uso interno',
  'secreto comercial',
  // fr
  'confidentiel(?:le)?',
  'usage interne',
  'secret commercial',
  // it
  'confidenziale',
  'strettamente riservato',
  'uso interno',
  'segreto commerciale',
  // pt
  'sigiloso',
  'segredo comercial',
  // ru
  'конфиденциальн\\p{L}{1,3}',
  'для внутреннего пользования',
  'коммерческ\\p{L}{2,3} тайн\\p{L}{1,2}',
];

const CONFIDENTIAL_ANYWHERE = [
  'سري للغاية',
  'للاستخدام الداخلي',
  'محرمانه',
  'فقط برای استفاده داخلی',
  'गोपनीय',
  '社外秘',
  '部外秘',
  '極秘',
  '機密',
  '机密',
  '仅供内部',
  '商业秘密',
  'ความลับ',
  'ลับเฉพาะ',
  'ใช้ภายในเท่านั้น',
];

const bounded = (words: string[]): RegExp =>
  // oxlint-disable-next-line security/detect-non-literal-regexp -- built from the fixed word lists above, never from input
  new RegExp(`(?<![\\p{L}\\p{M}])(?:${words.join('|')})(?![\\p{L}\\p{M}])`, 'giu');
const anywhere = (words: string[]): RegExp =>
  // oxlint-disable-next-line security/detect-non-literal-regexp -- built from the fixed word lists above, never from input
  new RegExp(words.join('|'), 'giu');

const words = (category: DeepDisclosureCategory, pattern: RegExp): DeepDisclosurePattern => ({
  category,
  pattern,
});

export const DEEP_DISCLOSURE_WORDS: readonly DeepDisclosurePattern[] = [
  words(DeepDisclosureCategory.HEALTH_MONEY, bounded(HEALTH_MONEY_SPACED)),
  words(DeepDisclosureCategory.HEALTH_MONEY, anywhere(HEALTH_MONEY_ANYWHERE)),
  words(DeepDisclosureCategory.CONFIDENTIAL, bounded(CONFIDENTIAL_SPACED)),
  words(DeepDisclosureCategory.CONFIDENTIAL, anywhere(CONFIDENTIAL_ANYWHERE)),
];
