import { isAsciiDigitCode, isAsciiWordCode } from '../ascii-class.utility';

describe('ascii-class utility', () => {
  it('matches \\d and \\w (no u flag) on every UTF-16 code', () => {
    const differs: number[] = [];
    for (let code = 0; code <= 0xff_ff; code += 1) {
      const character = String.fromCharCode(code);
      if (isAsciiDigitCode(code) !== /\d/.test(character)) differs.push(code);
      if (isAsciiWordCode(code) !== /\w/.test(character)) differs.push(code);
    }
    expect(differs).toEqual([]);
  });

  it('puts the code past the end of a text (NaN) in no class', () => {
    expect(isAsciiDigitCode(''.charCodeAt(0))).toBe(false);
    expect(isAsciiWordCode(''.charCodeAt(0))).toBe(false);
  });
});
