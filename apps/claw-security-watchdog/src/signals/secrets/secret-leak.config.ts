import type { KnownSecrets } from './secret-shapes';

/** Shorter values are too likely to appear in ordinary text. */
const MIN_LITERAL_LENGTH = 16;

/** The secrets this service already holds in its environment. Read here, kept in memory, never written. */
export function loadKnownSecrets(env: NodeJS.ProcessEnv = process.env): KnownSecrets {
  const signing = env['JWT_SECRET']?.trim() ?? '';
  const literals = [signing, env['INTER_SERVICE_AUTH_TOKEN'], env['CONTACT_SMTP_PASS']]
    .map((value) => value?.trim() ?? '')
    .filter((value) => value.length >= MIN_LITERAL_LENGTH);
  return { signingSecret: signing === '' ? null : signing, literals };
}
