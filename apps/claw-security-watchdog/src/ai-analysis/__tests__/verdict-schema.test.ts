import { describe, expect, it } from 'vitest';
import {
  extractFirstJsonObject,
  parseWatchdogVerdict,
  WatchdogVerdictParseError,
} from '../verdict-schema';

describe('extractFirstJsonObject', () => {
  it('extracts a JSON object embedded in surrounding prose', () => {
    const text = 'Sure, here is my answer: {"a": 1, "b": {"c": 2}} -- hope that helps!';
    expect(extractFirstJsonObject(text)).toBe('{"a": 1, "b": {"c": 2}}');
  });

  it('ignores braces inside string values when matching depth', () => {
    const text = '{"explanation": "this looks like a {fake} nested object", "ok": true}';
    expect(extractFirstJsonObject(text)).toBe(text);
  });

  it('handles an escaped quote inside a string without losing track of string state', () => {
    const text = '{"explanation": "a \\"quoted\\" word", "ok": true}';
    expect(extractFirstJsonObject(text)).toBe(text);
  });

  it('returns null when there is no object at all', () => {
    expect(extractFirstJsonObject('no json here')).toBeNull();
  });

  it('returns null when the opening brace never closes', () => {
    expect(extractFirstJsonObject('{"a": 1')).toBeNull();
  });
});

describe('parseWatchdogVerdict', () => {
  it('parses a well-formed verdict', () => {
    const raw = JSON.stringify({
      isLikelyRealThreat: true,
      confidence: 0.75,
      explanation: 'multiple failed logins from the same source in a short window',
      recommendedAction: 'alert',
    });

    expect(parseWatchdogVerdict(raw)).toEqual({
      isLikelyRealThreat: true,
      confidence: 0.75,
      explanation: 'multiple failed logins from the same source in a short window',
      recommendedAction: 'alert',
    });
  });

  it('tolerates chatty prose around the JSON object', () => {
    const raw = `Sure! Here's my verdict:\n${JSON.stringify({
      isLikelyRealThreat: false,
      confidence: 0.2,
      explanation: 'benign retry pattern',
      recommendedAction: 'none',
    })}\nLet me know if you need anything else.`;

    expect(parseWatchdogVerdict(raw).recommendedAction).toBe('none');
  });

  it('rejects output with no JSON object at all', () => {
    expect(() => parseWatchdogVerdict('I cannot help with that.')).toThrow(
      WatchdogVerdictParseError,
    );
  });

  it('rejects malformed JSON inside the braces', () => {
    expect(() => parseWatchdogVerdict('{isLikelyRealThreat: true,}')).toThrow(
      WatchdogVerdictParseError,
    );
  });

  it('rejects a verdict missing isLikelyRealThreat', () => {
    const raw = JSON.stringify({ confidence: 0.5, explanation: 'x', recommendedAction: 'none' });
    expect(() => parseWatchdogVerdict(raw)).toThrow(WatchdogVerdictParseError);
  });

  it('rejects a confidence outside [0, 1]', () => {
    const raw = JSON.stringify({
      isLikelyRealThreat: true,
      confidence: 1.5,
      explanation: 'x',
      recommendedAction: 'none',
    });
    expect(() => parseWatchdogVerdict(raw)).toThrow(WatchdogVerdictParseError);
  });

  it('rejects an empty explanation', () => {
    const raw = JSON.stringify({
      isLikelyRealThreat: true,
      confidence: 0.5,
      explanation: '   ',
      recommendedAction: 'none',
    });
    expect(() => parseWatchdogVerdict(raw)).toThrow(WatchdogVerdictParseError);
  });

  it('rejects an unknown recommendedAction', () => {
    const raw = JSON.stringify({
      isLikelyRealThreat: true,
      confidence: 0.5,
      explanation: 'x',
      recommendedAction: 'nuke-it',
    });
    expect(() => parseWatchdogVerdict(raw)).toThrow(WatchdogVerdictParseError);
  });
});
