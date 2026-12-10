import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { HighlightJobStatus } from '../../../../generated/prisma';
import {
  HIGHLIGHT_JOB_STATUS_SEARCH_WORDS,
  HIGHLIGHT_UPLOAD_SEARCH_WORDS,
} from '../constants/highlight-job-search.constants';

const DICTIONARIES: ReadonlyArray<readonly [string, string]> = [
  [
    'en',
    readFileSync(
      join(
        import.meta.dirname,
        '../../../../../../claw-frontend/src/lib/i18n/locales/highlights/en.ts',
      ),
      'utf8',
    ),
  ],
  [
    'ar',
    readFileSync(
      join(
        import.meta.dirname,
        '../../../../../../claw-frontend/src/lib/i18n/locales/highlights/ar.ts',
      ),
      'utf8',
    ),
  ],
  [
    'de',
    readFileSync(
      join(
        import.meta.dirname,
        '../../../../../../claw-frontend/src/lib/i18n/locales/highlights/de.ts',
      ),
      'utf8',
    ),
  ],
  [
    'es',
    readFileSync(
      join(
        import.meta.dirname,
        '../../../../../../claw-frontend/src/lib/i18n/locales/highlights/es.ts',
      ),
      'utf8',
    ),
  ],
  [
    'fa',
    readFileSync(
      join(
        import.meta.dirname,
        '../../../../../../claw-frontend/src/lib/i18n/locales/highlights/fa.ts',
      ),
      'utf8',
    ),
  ],
  [
    'fr',
    readFileSync(
      join(
        import.meta.dirname,
        '../../../../../../claw-frontend/src/lib/i18n/locales/highlights/fr.ts',
      ),
      'utf8',
    ),
  ],
  [
    'hi',
    readFileSync(
      join(
        import.meta.dirname,
        '../../../../../../claw-frontend/src/lib/i18n/locales/highlights/hi.ts',
      ),
      'utf8',
    ),
  ],
  [
    'it',
    readFileSync(
      join(
        import.meta.dirname,
        '../../../../../../claw-frontend/src/lib/i18n/locales/highlights/it.ts',
      ),
      'utf8',
    ),
  ],
  [
    'ja',
    readFileSync(
      join(
        import.meta.dirname,
        '../../../../../../claw-frontend/src/lib/i18n/locales/highlights/ja.ts',
      ),
      'utf8',
    ),
  ],
  [
    'pt',
    readFileSync(
      join(
        import.meta.dirname,
        '../../../../../../claw-frontend/src/lib/i18n/locales/highlights/pt.ts',
      ),
      'utf8',
    ),
  ],
  [
    'ru',
    readFileSync(
      join(
        import.meta.dirname,
        '../../../../../../claw-frontend/src/lib/i18n/locales/highlights/ru.ts',
      ),
      'utf8',
    ),
  ],
  [
    'th',
    readFileSync(
      join(
        import.meta.dirname,
        '../../../../../../claw-frontend/src/lib/i18n/locales/highlights/th.ts',
      ),
      'utf8',
    ),
  ],
  [
    'zh',
    readFileSync(
      join(
        import.meta.dirname,
        '../../../../../../claw-frontend/src/lib/i18n/locales/highlights/zh.ts',
      ),
      'utf8',
    ),
  ],
];

/** The web app owns the words; the search has its own copy, so a renamed label must fail here. */
describe('job search words match what the web app shows', () => {
  it.each(DICTIONARIES)('%s: every status label and the uploaded-file label', (_, dictionary) => {
    const block = /jobStatus: \{([^}]*)\}/.exec(dictionary)?.[1] ?? '';
    const labels = new Map(
      Array.from(block.matchAll(/\b([A-Z_]+): '([^']*)'/g), (match) => [match[1], match[2]]),
    );
    for (const status of Object.values(HighlightJobStatus)) {
      const label = labels.get(status);
      expect(label, status).toBeDefined();
      expect(HIGHLIGHT_JOB_STATUS_SEARCH_WORDS[status]).toContain(label);
    }
    const uploaded = /platformName: '([^']*)'/.exec(dictionary)?.[1];
    expect(HIGHLIGHT_UPLOAD_SEARCH_WORDS).toContain(uploaded);
  });
});
