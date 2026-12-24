import { describe, expect, it } from 'vitest';

import type { Locale } from '@/enums/locale.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';
import {
  describeAnsweringModel,
  isInternalProvider,
  describeExportedModel,
} from '@/utilities/message-model-label.utility';

function translatorFor(locale: string) {
  return (key: string, params?: Record<string, string | number>): string =>
    resolveTranslation(getDictionary(locale as Locale), key, params);
}

describe('describeAnsweringModel', () => {
  const t = translatorFor('en');

  it('says "File tools" for the platform file-turn pair, never the raw names', () => {
    expect(describeAnsweringModel('CLAW', 'file-turn', t)).toBe('File tools');
  });

  it('says "File tools" for the file generation lane, never "FILE_GENERATION / auto"', () => {
    expect(describeAnsweringModel('FILE_GENERATION', 'auto', t)).toBe('File tools');
  });

  it('says it for an internal provider whatever model name it carries', () => {
    expect(describeAnsweringModel('CLAW', null, t)).toBe('File tools');
    expect(describeAnsweringModel('FILE_GENERATION', 'anything', t)).toBe('File tools');
  });

  it('keeps the names of a real provider and model', () => {
    expect(describeAnsweringModel('OPENAI', 'gpt-5', t)).toBe('OPENAI / gpt-5');
    expect(describeAnsweringModel('local-ollama', 'glm-5.1:cloud', t)).toBe(
      'local-ollama / glm-5.1:cloud',
    );
  });

  it('hides a badge that names nothing', () => {
    expect(describeAnsweringModel(null, null, t)).toBeNull();
    expect(describeAnsweringModel('', '', t)).toBeNull();
    expect(describeAnsweringModel(undefined, undefined, t)).toBeNull();
  });

  it('shows the one name it has when the other is missing', () => {
    expect(describeAnsweringModel(null, 'gpt-5', t)).toBe('gpt-5');
    expect(describeAnsweringModel('OPENAI', null, t)).toBe('OPENAI');
  });

  it.each(['ar', 'de', 'es', 'fa', 'fr', 'hi', 'it', 'ja', 'pt', 'ru', 'th', 'zh'])(
    'has its own word in %s, not the English one and not the key',
    (locale) => {
      const label = describeAnsweringModel('CLAW', 'file-turn', translatorFor(locale));
      expect(label).not.toBeNull();
      expect(label).not.toBe('File tools');
      expect(label).not.toContain('toolsBadge');
      expect(label).not.toMatch(/CLAW|file-turn/u);
    },
  );
});

describe('isInternalProvider', () => {
  it('knows the two platform names and nothing else', () => {
    expect(isInternalProvider('CLAW')).toBe(true);
    expect(isInternalProvider('FILE_GENERATION')).toBe(true);
    expect(isInternalProvider('OPENAI')).toBe(false);
    expect(isInternalProvider(null)).toBe(false);
    expect(isInternalProvider(undefined)).toBe(false);
  });
});

describe('describeExportedModel', () => {
  it('writes the plain English word into an exported file', () => {
    expect(describeExportedModel('CLAW', 'file-turn')).toBe('File tools');
    expect(describeExportedModel('FILE_GENERATION', 'auto')).toBe('File tools');
  });

  it('keeps a real provider and model, and gives null for nothing', () => {
    expect(describeExportedModel('OPENAI', 'gpt-5')).toBe('OPENAI / gpt-5');
    expect(describeExportedModel(null, null)).toBeNull();
  });
});
