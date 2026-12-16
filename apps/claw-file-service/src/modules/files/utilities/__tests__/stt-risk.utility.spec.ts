import { describe, expect, it } from 'vitest';
import { acceptRecheck, assessTranscriptRisk } from '../stt-risk.utility';

const options = { hintedPrimary: 'ar', sizeBytes: 100_000 };

describe('assessTranscriptRisk', () => {
  it('finds numbers, digits in any script and number words', () => {
    expect(assessTranscriptRisk('السعر 423 ولا 370', options).hasNumbers).toBe(true);
    expect(assessTranscriptRisk('السعر ٤٢٣', options).hasNumbers).toBe(true);
    expect(assessTranscriptRisk('the price is twenty five', options).hasNumbers).toBe(true);
    expect(assessTranscriptRisk('مرحبا يا صديقي كيف حالك', options).hasNumbers).toBe(false);
  });

  it('finds a Latin name inside non-Latin speech, not inside Latin speech', () => {
    const mixed = assessTranscriptRisk('انا عايز اشتري Audi A3 جديدة', options);
    expect(mixed.hasLatinInNonLatin).toBe(true);
    expect(mixed.riskyTokens).toContain('Audi');
    expect(
      assessTranscriptRisk('I want to buy an Audi A3', { sizeBytes: 100 }).hasLatinInNonLatin,
    ).toBe(false);
  });

  it('finds [unclear]', () => {
    expect(assessTranscriptRisk('حاجة [unclear] كده', options).hasUnclear).toBe(true);
  });

  it('finds a very short answer for a long recording, and repetition', () => {
    expect(assessTranscriptRisk('اه', { sizeBytes: 500_000 }).isVeryShort).toBe(true);
    expect(assessTranscriptRisk('اه', { sizeBytes: 500 }).isVeryShort).toBe(false);
    expect(assessTranscriptRisk('دي دي دي دي دي', options).isRepetitive).toBe(true);
    expect(assessTranscriptRisk('a b a b a b a b a b a b a b', { sizeBytes: 1 }).isRepetitive).toBe(
      true,
    );
    expect(assessTranscriptRisk('كل كلمة مختلفة عن اللي قبلها هنا', options).isRepetitive).toBe(
      false,
    );
  });

  it('finds the wrong script for the hinted language', () => {
    expect(
      assessTranscriptRisk('this is clearly english text only', options).isLanguageMismatch,
    ).toBe(true);
    expect(assessTranscriptRisk('هذا نص عربي واضح تماما', options).isLanguageMismatch).toBe(false);
    expect(assessTranscriptRisk('this is english', { sizeBytes: 1 }).isLanguageMismatch).toBe(
      false,
    );
  });

  it('scores a clean note low and a risky one at or above 0.35', () => {
    expect(assessTranscriptRisk('كلام عادي جدا ما فيه ارقام', options).score).toBe(0);
    expect(assessTranscriptRisk('اشتريت MG7 جديدة', options).score).toBeGreaterThanOrEqual(0.35);
    expect(assessTranscriptRisk('اشتريتها ب 423', options).score).toBeGreaterThanOrEqual(0.35);
  });
});

describe('acceptRecheck', () => {
  const first = 'انا عايز اشتري ال ام جي 7 جديدة من المعرض اللي جنب البيت النهارده';
  const risk = assessTranscriptRisk(first, options);

  it('accepts a correction that touches only the risky span', () => {
    const second = 'انا عايز اشتري MG7 جديدة من المعرض اللي جنب البيت النهارده';
    const verdict = acceptRecheck(first, second, risk, options);
    expect(verdict).toEqual({ accepted: true, text: second });
  });

  it('accepts a brand fixed near a number (the Optra case)', () => {
    const f = 'عندي اوبرا موديل 2012 وعايز ابيعها بسعر كويس بعد ما اخلص الصيانة';
    const s = 'عندي Optra موديل 2012 وعايز ابيعها بسعر كويس بعد ما اخلص الصيانة';
    expect(acceptRecheck(f, s, assessTranscriptRisk(f, options), options).accepted).toBe(true);
  });

  it('rejects a change far from any risky span', () => {
    const second = 'انا عايز اشتري ال ام جي 7 قديمة من المحل اللي جنب البيت النهارده';
    const verdict = acceptRecheck(first, second, risk, options);
    expect(verdict.accepted).toBe(false);
  });

  it('rejects a rewrite, a different length, an unchanged text and an empty answer', () => {
    expect(acceptRecheck(first, 'كلام تاني خالص مختلف', risk, options).accepted).toBe(false);
    expect(acceptRecheck(first, first, risk, options)).toEqual({
      accepted: false,
      reason: 'unchanged',
    });
    expect(acceptRecheck(first, '   ', risk, options)).toEqual({
      accepted: false,
      reason: 'empty',
    });
    expect(acceptRecheck(first, `${first} ${first}`, risk, options).accepted).toBe(false);
  });

  it('rejects a refusal, echoed tags and fences', () => {
    expect(
      acceptRecheck(first, "I'm sorry, but I cannot process audio files.", risk, options).accepted,
    ).toBe(false);
    expect(acceptRecheck(first, `${first} <draft>x</draft>`, risk, options).accepted).toBe(false);
    expect(acceptRecheck(first, `\`\`\`${first}\`\`\``, risk, options).accepted).toBe(false);
  });

  it('rejects a change of script that is not a language fix', () => {
    const english = 'I want to buy a new MG7 from the showroom next to my house today ok';
    expect(acceptRecheck(first, english, risk, options).accepted).toBe(false);
  });

  it('accepts a different script when the first answer was the wrong language', () => {
    const wrong = 'this is the wrong language for the recording entirely';
    const wrongRisk = assessTranscriptRisk(wrong, options);
    expect(wrongRisk.isLanguageMismatch).toBe(true);
    const fixed = 'هذه هي اللغة الصحيحة للتسجيل بالكامل هنا';
    expect(acceptRecheck(wrong, fixed, wrongRisk, options).accepted).toBe(true);
    expect(acceptRecheck(wrong, 'still english text for it', wrongRisk, options).accepted).toBe(
      false,
    );
  });
});
