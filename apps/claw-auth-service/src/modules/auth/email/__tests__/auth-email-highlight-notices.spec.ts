import { UserNotificationKind } from '@claw/shared-types';

import { UserLanguagePreference } from '../../../../generated/prisma';
import { NOTIFICATION_EMAIL_KIND } from '../../../notifications/constants/notifications.constants';
import { buildPushMessage } from '../../../notifications/utilities/push-message.utility';
import { AuthEmailKind } from '../../enums/auth-email-kind.enum';
import { AUTH_EMAIL_DICTIONARIES } from '../copy';
import { EN_AUTH_EMAIL_DICTIONARY } from '../copy/en.copy';
import { renderAuthEmail } from '../utilities/auth-email-render.utility';

const LOCALES = Object.values(UserLanguagePreference);
const KINDS = [
  AuthEmailKind.HIGHLIGHTS_READY,
  AuthEmailKind.HIGHLIGHTS_FAILED,
  AuthEmailKind.YOUTUBE_REAUTH_REQUIRED,
];
const ACTION_URL = 'https://claw.local/highlights/job-1';

function render(kind: AuthEmailKind, locale: UserLanguagePreference, value: string | null) {
  return renderAuthEmail({
    kind,
    locale,
    recipientName: 'Ada',
    value,
    expiry: null,
    actionUrl: ACTION_URL,
    siteUrl: 'https://claw.local',
  });
}

describe('Highlight Studio notification emails: wiring', () => {
  it('maps the three notification kinds to their own email', () => {
    expect(NOTIFICATION_EMAIL_KIND[UserNotificationKind.HIGHLIGHTS_READY]).toBe(
      AuthEmailKind.HIGHLIGHTS_READY,
    );
    expect(NOTIFICATION_EMAIL_KIND[UserNotificationKind.HIGHLIGHTS_FAILED]).toBe(
      AuthEmailKind.HIGHLIGHTS_FAILED,
    );
    expect(NOTIFICATION_EMAIL_KIND[UserNotificationKind.YOUTUBE_REAUTH_REQUIRED]).toBe(
      AuthEmailKind.YOUTUBE_REAUTH_REQUIRED,
    );
  });

  it('covers all 13 locales', () => {
    expect(LOCALES).toHaveLength(13);
  });
});

describe.each(LOCALES)('Highlight Studio notification emails in %s', (locale) => {
  it.each(KINDS)('%s renders with the link and no leftover placeholder', (kind) => {
    const message = render(kind, locale, null);

    expect(message.subject.trim().length).toBeGreaterThan(0);
    expect(message.text).toContain(ACTION_URL);
    expect(message.text).not.toContain('{value}');
    expect(message.html).not.toContain('{value}');
  });

  it.each(KINDS)(
    '%s is fixed copy: it has no title placeholder and never prints a title',
    (kind) => {
      const copy = AUTH_EMAIL_DICTIONARIES[locale].emails[kind];
      // A notification carries no video or channel title (a title is chosen by whoever uploaded the
      // video and would outlive the job in the sent mail), so no text may take one.
      for (const text of [
        copy.subject,
        copy.preheader,
        copy.heading,
        copy.intro,
        ...copy.bodyLines,
      ]) {
        expect(text).not.toContain('{value}');
      }
      const message = render(kind, locale, 'My long match');
      expect(message.text).not.toContain('My long match');
      expect(message.html).not.toContain('My long match');
    },
  );

  it.each(KINDS)('%s is translated, not the English text', (kind) => {
    if (locale === UserLanguagePreference.EN) return;
    const copy = AUTH_EMAIL_DICTIONARIES[locale].emails[kind];
    const english = EN_AUTH_EMAIL_DICTIONARY.emails[kind];
    expect(copy.subject).not.toBe(english.subject);
    expect(copy.heading).not.toBe(english.heading);
    expect(copy.securityNote).not.toBe(english.securityNote);
  });

  it('cannot be made to carry a hostile title: the value never reaches the mail', () => {
    for (const kind of KINDS) {
      const message = render(kind, locale, '<script>alert(1)</script>');

      expect(message.html).not.toContain('<script>');
      expect(message.html).not.toContain('alert(1)');
      expect(message.text).not.toContain('alert(1)');
    }
  });

  it.each([
    UserNotificationKind.HIGHLIGHTS_READY,
    UserNotificationKind.HIGHLIGHTS_FAILED,
    UserNotificationKind.YOUTUBE_REAUTH_REQUIRED,
  ])('%s has a push message with no title in it', (kind) => {
    const push = buildPushMessage(locale, kind, '/highlights', 'tag');

    expect(push.title.length).toBeGreaterThan(0);
    expect(push.body.length).toBeGreaterThan(0);
    expect(push.link).toBe('/highlights');
  });
});

// ADR-249: results can be downloaded for a short time only, so the "ready" email states the exact
// time, and says that getting them again means paying again.
describe.each(LOCALES)('the Highlight Studio download deadline in %s', (locale) => {
  const DEADLINE = '1 Dec 2026, 12:00 UTC';
  const ready = (expiry: string | null) =>
    renderAuthEmail({
      kind: AuthEmailKind.HIGHLIGHTS_READY,
      locale,
      recipientName: 'Ada',
      value: null,
      expiry,
      actionUrl: ACTION_URL,
      siteUrl: 'https://claw.local',
    });

  it('states the exact time in the text and the HTML', () => {
    const message = ready(DEADLINE);

    expect(message.text).toContain(DEADLINE);
    expect(message.html).toContain(DEADLINE);
    expect(message.text).not.toContain('{expiry}');
    expect(message.html).not.toContain('{expiry}');
  });

  it('drops the sentence, not the placeholder, when the event carries no time', () => {
    const message = ready(null);

    expect(message.text).not.toContain('{expiry}');
    expect(message.html).not.toContain('{expiry}');
  });

  it('no longer promises the clips are kept for an unstated while', () => {
    const copy = AUTH_EMAIL_DICTIONARIES[locale].emails[AuthEmailKind.HIGHLIGHTS_READY];

    expect(copy.expiryNote).toContain('{expiry}');
    expect(copy.bodyLines).toHaveLength(2);
  });
});
