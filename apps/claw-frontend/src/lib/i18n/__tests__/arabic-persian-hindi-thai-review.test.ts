import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';

import { CODE_LABELS_TRANSLATIONS } from '../locales/code-labels-translations';
import { RESEARCH_NOTICE_TRANSLATIONS } from '../locales/research-notice-translations';
import { th } from '../locales/th';

describe('translation review of ar, fa, hi and th', () => {
  it('keeps the Thai download label free of a stray file extension', () => {
    expect(th.gmail.message.download).toBe('ดาวน์โหลด {name}');
  });

  it('says text transcription in Persian, never a bare "implementation"', () => {
    for (const value of Object.values(RESEARCH_NOTICE_TRANSLATIONS[Locale.FA].speech)) {
      expect(value).toContain('متن');
    }
  });

  it('reads the Thai running download as downloading', () => {
    expect(CODE_LABELS_TRANSLATIONS[Locale.TH].pullStatus.RUNNING).toBe('กำลังดาวน์โหลด');
  });
});
