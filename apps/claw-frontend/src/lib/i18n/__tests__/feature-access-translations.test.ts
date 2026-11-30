import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { getDictionary, getTranslation } from '@/lib/i18n/translations';

function flatten(value: unknown, prefix: string, out: Record<string, string>) {
  if (typeof value === 'string') {
    out[prefix] = value;
    return out;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    flatten(child, prefix === '' ? key : `${prefix}.${key}`, out);
  }
  return out;
}

/** Keys the backends send or the new screens build at runtime. */
const BACKEND_KEYS = [
  'chat.errors.privacyFirstNoLocalModel',
  'chat.errors.localOnlyConversationCloudModel',
  'workspace.ai_action.token_quota_exceeded',
  'billing.features.THREAD_GENERATION',
  'adminRoles.group.PRODUCT_FEATURES',
  'chat.threadProgress.startError.featureNotPermitted',
  'chat.threadProgress.startError.featureNotInPlan',
  'chat.threadProgress.startError.featureClosed',
  'chat.threadProgress.startError.accessUnavailable',
];

const PLACEHOLDER = /\{(\w+)\}/g;
const placeholders = (text: string): string[] =>
  [...text.matchAll(PLACEHOLDER)].map((match) => match[1] ?? '').toSorted();

describe('product-feature translations', () => {
  const english = flatten(getDictionary(Locale.EN).featureAccess, '', {});
  const others = Object.values(Locale).filter((locale) => locale !== Locale.EN);

  it.each(Object.values(Locale))('%s answers every backend key', (locale) => {
    expect(BACKEND_KEYS.filter((key) => getTranslation(locale, key) === key)).toEqual([]);
  });

  it.each(others)('%s translates the sentences rather than repeating English', (locale) => {
    const localized = flatten(getDictionary(locale).featureAccess, '', {});
    const repeated = Object.entries(english)
      .filter(([key, value]) => value.split(' ').length > 3 && localized[key] === value)
      .map(([key]) => key);
    expect(repeated).toEqual([]);
  });

  it.each(others)('%s keeps every placeholder', (locale) => {
    const localized = flatten(getDictionary(locale).featureAccess, '', {});
    const broken = Object.entries(english)
      .filter(
        ([key, value]) => placeholders(value).join() !== placeholders(localized[key] ?? '').join(),
      )
      .map(([key]) => key);
    expect(broken).toEqual([]);
  });
});
