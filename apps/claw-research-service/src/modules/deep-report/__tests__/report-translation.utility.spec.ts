import {
  preservesFacts,
  splitForTranslation,
  translationOf,
} from '../utilities/report-translation.utility';

describe('splitForTranslation', () => {
  it('cuts between paragraphs and loses nothing', () => {
    const report = ['# Title', 'a'.repeat(60), 'b'.repeat(60), 'c'.repeat(10)].join('\n\n');
    const parts = splitForTranslation(report, 80);
    expect(parts.every((part) => part.length <= 80)).toBe(true);
    expect(parts.join('\n\n')).toBe(report);
  });

  it('cuts a paragraph longer than a part, keeping every character', () => {
    const parts = splitForTranslation('x'.repeat(205), 100);
    expect(parts).toHaveLength(3);
    expect(parts.join('')).toBe('x'.repeat(205));
  });
});

describe('preservesFacts', () => {
  const source = 'Sales rose 1,250 units in 2026 [1][2]. See https://a.example/x?y=1.';

  it('accepts a translation that keeps links, citation numbers and figures', () => {
    expect(
      preservesFacts(
        source,
        'Der Absatz stieg 2026 um 1.250 [1][2]. Siehe https://a.example/x?y=1.',
      ),
    ).toBe(true);
    expect(preservesFacts(source, '2026年增长了1250 [1][2]。见 https://a.example/x?y=1。')).toBe(
      true,
    );
  });

  it('accepts figures written with Arabic digits', () => {
    expect(preservesFacts('In 2026 [1].', 'في ٢٠٢٦ [1].')).toBe(true);
  });

  it.each([
    ['a lost citation', 'In 2026 1250 [1] https://a.example/x?y=1'],
    ['an invented citation', 'In 2026 1250 [1][2][3] https://a.example/x?y=1'],
    ['a changed link', 'In 2026 1250 [1][2] https://evil.example/x'],
    ['an added link', 'In 2026 1250 [1][2] https://a.example/x?y=1 https://evil.example/'],
    ['a lost figure', 'In 2026 [1][2] https://a.example/x?y=1'],
  ])('refuses %s', (_name, translated) => {
    expect(preservesFacts(source, translated)).toBe(false);
  });
});

describe('translationOf', () => {
  it('reads the translation field and nothing else', () => {
    expect(translationOf('{"translation":"hallo"}')).toBe('hallo');
    expect(translationOf('hallo')).toBeNull();
    expect(translationOf('{"translation":""}')).toBeNull();
    expect(translationOf(null)).toBeNull();
  });
});
