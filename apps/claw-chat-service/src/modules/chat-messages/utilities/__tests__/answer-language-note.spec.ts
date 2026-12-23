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
    expect(note).toContain(
      'note, not written by the user: reply in English. The words of the user, "ok"',
    );
  });

  it('takes the newest earlier message that shows a language', () => {
    expect(noteFor('fr', 'اكتبلي ايميل للمدير', 'what is the capital of France', 'ok')).toContain(
      'user: reply in English.',
    );
  });

  it('does not take a language an earlier message only asked for', () => {
    expect(noteFor('de', 'write me an email in French to the landlord', 'ok')).toContain(
      'user: reply in English.',
    );
  });

  it.each(['BTC', 'iphone 18', 'ps5', 'OK!', 'pdf', 'windows 11 pro'])(
    'leads with the earlier language for a name or a number: %s',
    (message) => {
      expect(noteFor('fr', '¿qué es ethereum y para qué sirve?', message)).toContain(
        'not written by the user: reply in Spanish.',
      );
    },
  );

  it.each([
    'ya3ni eh inflation?',
    '3ayez pizza',
    'cheaper ones?',
    'und yaml?',
    'latest news about thailand',
    'y mas baratas?',
    'طيب و 2027؟',
    'AIUTAMI',
  ])('lets words that can show a language decide: %s', (message) => {
    expect(noteFor('fr', 'расскажи про Москву', message)).toContain(
      'reply in the language of these words of the user',
    );
  });

  it('reads the earlier language from the answer when the question is too short to show it', () => {
    const joke = "Why don't skeletons fight each other? They don't have the guts.";
    const turns = [
      { id: 'a', role: 'USER', content: 'tell me a short joke' },
      { id: 'b', role: 'ASSISTANT', content: joke },
      { id: 'c', role: 'USER', content: 'ok' },
    ];
    const note = runWithAppLanguage('ru', () => linkedLanguageNoteFields(turns)).linkedLanguageNote;
    expect(note?.note).toContain('not written by the user: reply in English.');
  });

  it('does not take the language of an answer the user asked for in another one', () => {
    const turns = [
      { id: 'a', role: 'USER', content: 'pizza recipe in French' },
      {
        id: 'b',
        role: 'ASSISTANT',
        content: 'Voici la recette de la pizza pour les amis et la famille.',
      },
      { id: 'c', role: 'USER', content: 'ok' },
    ];
    const note = runWithAppLanguage('en', () => linkedLanguageNoteFields(turns)).linkedLanguageNote;
    expect(note?.note).not.toContain('reply in French');
  });

  it('asks the model for the earlier language only when code could not tell it', () => {
    expect(noteFor('de', 'pizza margherita', '👍')).toContain(
      'so reply in the language the user wrote earlier in this conversation, otherwise German.',
    );
  });

  it('says that ordinary words without a sentence show their language', () => {
    expect(noteFor('de', 'best budget phone')).toContain('Ordinary words show their language');
  });

  it.each([
    ['ok y que documentos necesito para viajar', 'quanto custa um voo para lisboa', 'Spanish'],
    ['ok and hbo max?', 'wie viel kostet netflix', 'English'],
    ['und in münchen?', 'how much is a kebab in berlin', 'German'],
  ])('names the language of a short follow-up in another language: %s', (message, before, name) => {
    const note = noteFor('fr', before, message);
    expect(note).toContain(`(these words are ${name})`);
    expect(note.split('\n').at(-1)).toContain(`Write the whole answer in ${name}, `);
  });

  it.each([
    'what does "der die das" mean',
    'fix this: el gato y los perros',
    'e a roma?',
    'what is a black hole? answer in french pls',
    'como hago para bajar de peso rapido?',
    'اشرحلي يعني ايه بلوكتشين',
    'die hard',
    'wetter morgen in hamburg',
    'cheaper ones?',
  ])('names none when code cannot be sure or the words may be quoted: %s', (message) => {
    expect(noteFor('fr', 'расскажи про Москву', message)).not.toContain('(these words are');
  });

  it.each([
    ['cuanto es el precio de la casa', 'Spanish'],
    ['wie wird das wetter morgen in hamburg', 'German'],
  ])(
    'does not let a shared word turn an earlier message into another language: %s',
    (before, name) => {
      expect(noteFor('fr', before, 'ok')).toContain(`user: reply in ${name}.`);
    },
  );

  it('keeps the link-only note, and gives an empty message none', () => {
    expect(noteFor('fr', 'https://example.test/a')).toContain('only a link, so reply in French.');
    expect(noteFor('fr', '  ')).toBe('');
    expect(linkedLanguageNoteFields([])).toEqual({});
  });
});
