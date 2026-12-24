import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { SMART_ROUTER_ADMIN_TRANSLATIONS } from '@/lib/i18n/locales/smart-router-admin-translations';

const LOCALES = Object.values(Locale);
const english = SMART_ROUTER_ADMIN_TRANSLATIONS[Locale.EN].assistant;

describe('Read-aloud voice admin text', () => {
  it('says in English what an empty list and an OpenAI-only list now mean', () => {
    expect(english.ttsVoiceDescription).toContain('If this list is empty');
    expect(english.ttsVoiceDescription).toContain('media settings (voice 1 to voice 4)');
    expect(english.ttsVoiceDescription).toContain('only OpenAI models');
    expect(english.ttsVoiceDescription).toContain('6 January 2027');
    expect(english.ttsVoiceEmpty).toContain('speech voices from the media settings');
  });

  it('no longer says an empty list dims the Read aloud button, nor that only -tts and tts-1 models work', () => {
    for (const locale of LOCALES) {
      const text = SMART_ROUTER_ADMIN_TRANSLATIONS[locale].assistant;
      expect(text.ttsVoiceEmpty.toLowerCase(), locale).not.toContain('dimmed');
      expect(text.ttsVoiceDescription, locale).not.toContain('tts-1-hd');
    }
  });

  it.each(LOCALES)('%s names the four providers and the OpenAI end date', (locale) => {
    const { ttsVoiceDescription, ttsVoiceEmpty } =
      SMART_ROUTER_ADMIN_TRANSLATIONS[locale].assistant;
    for (const name of ['Gemini', 'xAI', 'OpenRouter', 'OpenAI']) {
      expect(ttsVoiceDescription, name).toContain(name);
    }
    expect(ttsVoiceDescription).toMatch(/2027|۲۰۲۷/u);
    expect(ttsVoiceEmpty.trim().length).toBeGreaterThan(0);
  });

  it.each(LOCALES.filter((locale) => locale !== Locale.EN))(
    '%s is translated, not English',
    (locale) => {
      const text = SMART_ROUTER_ADMIN_TRANSLATIONS[locale].assistant;
      expect(text.ttsVoiceDescription).not.toBe(english.ttsVoiceDescription);
      expect(text.ttsVoiceEmpty).not.toBe(english.ttsVoiceEmpty);
    },
  );
});
