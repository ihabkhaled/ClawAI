import { CONNECT_LOCALE } from '../constants/connect-requests.constants';

/** The English name and summary of an entry's stored translations; empty strings when they are not there. */
export function localizeText(translations: unknown): { name: string; summary: string } {
  if (typeof translations !== 'object' || translations === null) return { name: '', summary: '' };
  const english: unknown = Reflect.get(translations, CONNECT_LOCALE);
  if (typeof english !== 'object' || english === null) return { name: '', summary: '' };
  const name: unknown = Reflect.get(english, 'name');
  const summary: unknown = Reflect.get(english, 'summary');
  return {
    name: typeof name === 'string' ? name : '',
    summary: typeof summary === 'string' ? summary : '',
  };
}
