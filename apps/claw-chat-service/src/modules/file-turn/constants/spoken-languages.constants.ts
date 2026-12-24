// invariant(wire): BCP-47 for "not determined"
export const UNREAD_LANGUAGE = 'und';

const ARABIC = [
  'ara',
  'arb',
  'arz',
  'ary',
  'ars',
  'arq',
  'afb',
  'apc',
  'ajp',
  'acm',
  'acw',
  'acq',
  'aeb',
  'ayl',
  'apd',
  'abv',
];
const PERSIAN = ['fas', 'per', 'pes', 'prs'];
const CHINESE = ['zho', 'chi', 'cmn', 'yue', 'wuu', 'nan', 'hak'];

/** ISO 639-3 codes of what people speak, as the language the platform answers them in. */
export const SPOKEN_LANGUAGES: ReadonlyMap<string, string> = new Map([
  ...ARABIC.map((code): [string, string] => [code, 'ar']),
  ...PERSIAN.map((code): [string, string] => [code, 'fa']),
  ...CHINESE.map((code): [string, string] => [code, 'zh']),
]);
