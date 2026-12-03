import type { HighlightAdminJobView } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { ResearchRunStatus, ResearchWorkflowKind } from '@/enums/research-run.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';
import { adminHighlightJobColumns } from '@/utilities/highlight-admin-columns.utility';

const platformCell = (platform: string): unknown => {
  const column = adminHighlightJobColumns(
    (key: string) => key,
    'en',
    () => undefined,
  ).find((entry) => entry.key === 'platform');
  return column?.render({ platform } as unknown as HighlightAdminJobView);
};

describe('the admin Highlight job table names the platform', () => {
  it('uses the platform brand name, and the upload label for a file', () => {
    expect(platformCell('YOUTUBE')).toBe('YouTube');
    expect(platformCell('TWITCH')).toBe('Twitch');
    expect(platformCell('UPLOAD')).toBe('highlights.upload.platformName');
  });

  it('shows a platform it does not know as sent', () => {
    expect(platformCell('SOMETHING_NEWER')).toBe('SOMETHING_NEWER');
  });
});

describe('the new device-finding strings exist in every language', () => {
  const keys = [
    'accessibility.breadcrumb',
    ...Object.values(ResearchWorkflowKind).map((value) => `research.runs.workflows.${value}`),
    ...Object.values(ResearchRunStatus).map((value) => `research.runs.statuses.${value}`),
  ];

  it.each(Object.values(Locale))('%s', (locale) => {
    const dictionary = getDictionary(locale);
    const english = getDictionary(Locale.EN);
    for (const key of keys) {
      const text = resolveTranslation(dictionary, key);
      expect(text, key).not.toBe(key);
      if (locale !== Locale.EN) {
        expect(text, key).not.toBe(resolveTranslation(english, key));
      }
    }
  });
});
