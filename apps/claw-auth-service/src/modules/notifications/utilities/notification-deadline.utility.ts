import type { UserLanguagePreference } from '../../../generated/prisma';

/**
 * A deadline an event carries, written for an email in the reader's language. An email cannot know
 * the reader's time zone, so it says UTC and says so; the app shows the same moment in local time.
 * Null when there is no time or it cannot be read: the sentence about it is then left out.
 */
export function formatNotificationDeadline(
  iso: string | undefined,
  language: UserLanguagePreference,
): string | null {
  const deadline = new Date(iso ?? '');
  if (Number.isNaN(deadline.getTime())) return null;
  const text = new Intl.DateTimeFormat(language.toLowerCase(), {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(deadline);
  return `${text} UTC`;
}
