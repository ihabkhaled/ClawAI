import { describe, expect, it } from 'vitest';

import { WEB_FETCH_UNPROVEN_ADDRESS_MESSAGE } from '../../constants/research-url-provenance.constants';
import {
  assertProvenFetchAddress,
  buildResearchAddressIndex,
  conversationProvenance,
  isProvenAddress,
  researchAddressKey,
  toolLoopProvenance,
} from '../research-url-provenance.utility';
import { fenceWebSearchToolResult } from '../web-tool-result-fence.utility';

const allowed = (url: string, input: Parameters<typeof toolLoopProvenance>[0]): boolean =>
  isProvenAddress(url, buildResearchAddressIndex(toolLoopProvenance(input)));

describe('researchAddressKey', () => {
  it('ignores scheme, www, a trailing slash, a fragment and sentence punctuation', () => {
    const key = researchAddressKey('https://example.com/a');
    expect(researchAddressKey('http://www.example.com/a/#part')).toBe(key);
    expect(researchAddressKey('https://EXAMPLE.com/a).')).toBe(key);
  });

  it('keeps port, path case and query, and refuses what is not a plain web address', () => {
    expect(researchAddressKey('https://example.com:8443/a')).not.toBe(
      researchAddressKey('https://example.com/a'),
    );
    expect(researchAddressKey('https://example.com/A')).not.toBe(
      researchAddressKey('https://example.com/a'),
    );
    expect(researchAddressKey('javascript:alert(1)')).toBeNull();
    expect(researchAddressKey('https://user:pass@example.com/')).toBeNull();
    expect(researchAddressKey('nonsense')).toBeNull();
  });
});

describe('conversationProvenance', () => {
  it('reads user text and stored sources, and nothing an assistant merely wrote', () => {
    const proof = conversationProvenance([
      {
        role: 'USER',
        content: 'see typed.example.com/page',
        metadata: {
          research: {
            bundle: {
              items: [
                {
                  url: 'https://found.example.com/1',
                  snippet: 'more at https://linked.example.com/2',
                },
              ],
            },
          },
        },
      },
      {
        role: 'ASSISTANT',
        content: 'try https://invented.example.com/x',
        metadata: { citations: [{ url: 'https://cited.example.com/3' }] },
      },
      { role: 'ASSISTANT', content: '', metadata: null },
    ]);

    expect(proof.typedTexts).toEqual(['see typed.example.com/page']);
    expect(proof.readUrls).toEqual([
      'https://found.example.com/1',
      'https://linked.example.com/2',
      'https://cited.example.com/3',
    ]);
  });

  it('reads malformed stored metadata as proving nothing', () => {
    expect(
      conversationProvenance([
        {
          role: 'USER',
          content: '',
          metadata: { research: 'x', citations: [null, 7, { url: 5 }] },
        },
      ]).readUrls,
    ).toEqual([]);
  });
});

// A model's web_fetch may follow any link it was GIVEN; it may not compose one.
describe('web_fetch in the tool loop', () => {
  const searchResult = fenceWebSearchToolResult({
    hits: [
      {
        title: 'Guide',
        url: 'https://found.example.com/guide',
        content: 'read https://deep.example.com/next',
      },
    ],
  });
  const base = { wireMessages: [] as { role: string; content: string }[], storedMessages: [] };

  it('follows a link from a search result, and one written inside that result', () => {
    const input = { ...base, wireMessages: [{ role: 'tool', content: searchResult }] };

    expect(allowed('https://found.example.com/guide', input)).toBe(true);
    expect(allowed('https://deep.example.com/next', input)).toBe(true);
  });

  it('follows links from the user, the system prompt, a crawled page and the platform', () => {
    const input = {
      wireMessages: [
        { role: 'system', content: 'Sources: https://evidence.example.com/a' },
        { role: 'user', content: 'read user.example.com/b' },
      ],
      storedMessages: [],
      crawlPages: [
        { url: 'https://crawled.example.com/c', content: 'see https://crawled.example.com/d' },
      ],
      siteUrl: 'https://claw.example',
    };

    for (const url of [
      'https://evidence.example.com/a',
      'https://user.example.com/b',
      'https://crawled.example.com/c',
      'https://crawled.example.com/d',
      'https://claw.example/any/page',
    ]) {
      expect(allowed(url, input)).toBe(true);
    }
  });

  it('proves nothing from the model own turns, a failed call or an unfenced result', () => {
    const input = {
      ...base,
      wireMessages: [
        { role: 'assistant', content: 'https://invented.example.com/a' },
        { role: 'tool', content: '{"error":"failed https://echoed.example.com/b"}' },
      ],
    };

    expect(allowed('https://invented.example.com/a', input)).toBe(false);
    expect(allowed('https://echoed.example.com/b', input)).toBe(false);
  });

  it('refuses a seen address with data added to it (the exfiltration shape)', () => {
    const input = { ...base, wireMessages: [{ role: 'tool', content: searchResult }] };

    expect(allowed('https://found.example.com/guide?secret=abc', input)).toBe(false);
  });

  it('refuses with a message that sends the model to search and never repeats the address', () => {
    const index = buildResearchAddressIndex({ typedTexts: [], readUrls: [] });
    const call = { function: { arguments: { url: 'https://guessed.example.com/x' } } };

    expect(() => assertProvenFetchAddress(call, index)).toThrow(WEB_FETCH_UNPROVEN_ADDRESS_MESSAGE);
    expect(WEB_FETCH_UNPROVEN_ADDRESS_MESSAGE).toContain('web_search');
    expect(WEB_FETCH_UNPROVEN_ADDRESS_MESSAGE).not.toContain('guessed.example.com');
  });

  it('leaves a call with no address to the tool own argument error', () => {
    const index = buildResearchAddressIndex({ typedTexts: [], readUrls: [] });

    expect(() => assertProvenFetchAddress({ function: { arguments: {} } }, index)).not.toThrow();
  });
});
