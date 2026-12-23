// The language a turn is answered in when its newest message shows none (ADR-323): decided here, not by the model.
import { describe, expect, it } from 'vitest';

import { linkedLanguageNoteFields } from '../media-link-block.utility';
import { runWithAppLanguage } from '../app-language.utility';

const noteFor = (app: string | undefined, ...turns: readonly string[]): string => {
  const messages = turns.map((content, index) => ({
    id: `m${String(index)}`,
    role: 'USER',
    content,
  }));
  return (
    runWithAppLanguage(app, () => linkedLanguageNoteFields(messages)).linkedLanguageNote?.note ?? ''
  );
};

describe('linkedLanguageNoteFields', () => {
  it.each([
    ['es', 'Spanish'],
    ['fa', 'Persian'],
    ['ar', 'Arabic'],
  ])('answers a first message that is only an emoji in the app language (%s)', (app, name) => {
    expect(noteFor(app, '😂')).toContain(`this message has no words, so reply in ${name}.`);
  });

  it('answers an emoji in the language the user wrote before, not the app language', () => {
    expect(noteFor('en', 'عايز اعرف عاصمة استراليا', '👍')).toContain('so reply in Arabic.');
  });

  it('names the earlier language for a word every language uses', () => {
    const note = noteFor('ru', 'tell me a joke about the weather', 'ok');
    expect(note).toContain('these words of the user: "ok"');
    expect(note).toContain('reply in English. Text the user pasted');
  });

  it('takes the newest earlier message that shows a language', () => {
    expect(noteFor('en', 'اكتبلي ايميل للمدير', 'what is the capital of France', 'ok')).toContain(
      'reply in English. Text',
    );
  });

  it('does not take a language an earlier message only asked for', () => {
    expect(noteFor('en', 'write me an email in French to the landlord', 'ok')).toContain(
      'reply in English. Text',
    );
  });

  it('asks the model for the earlier language only when code could not tell it', () => {
    expect(noteFor('de', 'pizza margherita', '👍')).toContain(
      'so reply in the language the user wrote earlier in this conversation, otherwise German.',
    );
  });

  it('says that ordinary words without a sentence show their language', () => {
    expect(noteFor('de', 'best budget phone')).toContain('Ordinary words show their language');
  });

  it('keeps the link-only note, and gives an empty message none', () => {
    expect(noteFor('fr', 'https://example.test/a')).toContain('only a link, so reply in French.');
    expect(noteFor('fr', '  ')).toBe('');
    expect(linkedLanguageNoteFields([])).toEqual({});
  });
});
