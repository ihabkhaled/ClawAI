import {
  allTexts,
  elapsedMs,
  sampleTexts,
} from '../../../../common/utilities/__tests__/text-samples.helper';
import { findSlackChannelReferences } from '../slack-channel-reference.utility';

// The pattern this replaced, kept here only to prove the scan answers the same on short texts.
const FORMER_PATTERN = /<#[A-Z0-9]+\|[^>]+>/g;

function former(content: string): string[] {
  return [...content.matchAll(FORMER_PATTERN)].map((match) => match[0]);
}

describe('findSlackChannelReferences', () => {
  it.each([
    ['see <#C024BE91L|general> now', ['<#C024BE91L|general>']],
    ['<#C1|a><#C2|b>', ['<#C1|a>', '<#C2|b>']],
    ['<#C1|a<#C2|b>', ['<#C1|a<#C2|b>']],
    ['<#C1|<>', ['<#C1|<>']],
    ['<#|a> <#c1|a> <#C1 a> <#C1|>', []],
    ['<#C1|> <#C2|x>', ['<#C2|x>']],
    ['<#C1|a', []],
    ['', []],
  ])('reads %j as %j', (content, expected) => {
    expect(findSlackChannelReferences(content)).toEqual(expected);
  });

  it('answers as the former pattern on every text of up to 7 pieces', () => {
    const texts = allTexts(['<#', 'A', '|', '>', 'a', '1', '\n'], 7);
    expect(texts.length).toBeGreaterThan(900_000);
    expect(
      texts.filter(
        (text) => findSlackChannelReferences(text).join('\u0000') !== former(text).join('\u0000'),
      ),
    ).toEqual([]);
  });

  it('answers as the former pattern on 60,000 generated texts', () => {
    const alphabet = ['<#', '<', '#', 'C0', 'A', '|', '||', '>', '>>', 'name', ' ', '\n', 'a', '9'];
    const texts = sampleTexts(alphabet, 60_000, 20);
    expect(
      texts.filter(
        (text) => JSON.stringify(findSlackChannelReferences(text)) !== JSON.stringify(former(text)),
      ),
    ).toEqual([]);
  });

  // The former pattern took 0.3 seconds on 65,536 characters of "<#A|" (measured 2026-11-29): the
  // most one stored object can hold, on the service's only thread.
  it.each([
    ['<#A|', '<#A|'.repeat(50_000)],
    ['<#A|b', '<#A|b'.repeat(40_000)],
    ['<#A', '<#A'.repeat(66_667)],
    ['<#A|>', '<#A|>'.repeat(40_000)],
    ['closed references', '<#C1|general> '.repeat(14_286)],
  ])('reads 200,000 characters of %s in under 500 ms', (_name, content) => {
    expect(elapsedMs(findSlackChannelReferences, content)).toBeLessThan(500);
  });
});
