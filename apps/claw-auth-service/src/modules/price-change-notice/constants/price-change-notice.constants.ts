import { UserLanguagePreference } from '../../../generated/prisma';

// invariant(math): bound by @Interval at boot; how many days before the end the mail goes is the setting.
export const PRICE_CHANGE_NOTICE_INTERVAL_MS = 60 * 60 * 1000;
export const PRICE_CHANGE_NOTICE_LOCK_KEY = 'auth:price-change-notice:lock';
export const PRICE_CHANGE_NOTICE_LAST_RUN_KEY = 'auth:price-change-notice:last-run';
// invariant(math): longer than one run; the unique rows, not this lock, are what stop a second mail.
export const PRICE_CHANGE_NOTICE_LOCK_TTL_SECONDS = 15 * 60;
// invariant(math): rows read per query; how many mails one run sends is the setting.
export const PRICE_CHANGE_NOTICE_PAGE_SIZE = 200;
export const PRICE_CHANGE_NOTICE_BILLING_PATH = '/billing';

// invariant(math): the ceiling of payment-service's grace window, which auth's end date includes.
export const PRICE_CHANGE_GRACE_CEILING_DAYS = 7;

/** Gregorian dates in every language: the billing page shows the same calendar. */
export const PRICE_CHANGE_FORMAT_LOCALES: Record<UserLanguagePreference, string> = {
  [UserLanguagePreference.EN]: 'en-US',
  [UserLanguagePreference.AR]: 'ar-u-ca-gregory',
  [UserLanguagePreference.DE]: 'de-DE',
  [UserLanguagePreference.ES]: 'es-ES',
  [UserLanguagePreference.FA]: 'fa-IR-u-ca-gregory',
  [UserLanguagePreference.FR]: 'fr-FR',
  [UserLanguagePreference.HI]: 'hi-IN',
  [UserLanguagePreference.IT]: 'it-IT',
  [UserLanguagePreference.JA]: 'ja-JP',
  [UserLanguagePreference.PT]: 'pt-BR',
  [UserLanguagePreference.RU]: 'ru-RU',
  [UserLanguagePreference.TH]: 'th-TH-u-ca-gregory',
  [UserLanguagePreference.ZH]: 'zh-CN',
};

// invariant(math): later than any term, so a count covers every running one.
export const PRICE_CHANGE_ANY_END = new Date('9999-12-31T00:00:00.000Z');
// Payment serves every route under /api/v1, and PAYMENT_SERVICE_URL carries no path.
export const PAYMENT_SUBSCRIPTION_PATH_PREFIX = '/api/v1/internal/payments/subscriptions';
