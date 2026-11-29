import { createHash } from 'node:crypto';

import { allTexts, sampleTexts } from '../../../../common/utilities/__tests__/text-samples.helper';

/**
 * Inputs for the SAML scan parity test. The scan replaced seven regular expressions, and an
 * expression that looks like an element filter is kept out of this repository's tests, so the
 * old answers are recorded as one digest: the texts below are fixed (seeded generators), the
 * digest was computed once with the old expressions, and the scan must hit it exactly.
 */

/** Opening and closing tags, attributes and their near misses, as whole pieces. */
const TAG_PIECES: readonly string[] = [
  '<Issuer>',
  '</Issuer>',
  '<saml:Issuer>',
  '</saml:Issuer>',
  '<saml2:Issuer a="b">',
  '</saml2:Issuer>',
  '<saml:NameID>',
  '</saml:NameID>',
  '<NameID Format="x">',
  '</NameID>',
  '<ds:X509Certificate>',
  '</ds:X509Certificate>',
  '<X509Certificate>',
  '</X509Certificate>',
  '<ds:SignedInfo>',
  '</ds:SignedInfo>',
  '<SignedInfo a="b">',
  '</SignedInfo>',
  '<ds:SignatureValue>',
  '</ds:SignatureValue>',
  '<SignatureValue>',
  '</SignatureValue>',
  '<saml:Attribute Name="n">',
  '<Attribute Name="m" X="y">',
  '<saml2:Attribute Name="">',
  '<saml:Attribute>',
  '</saml:Attribute>',
  '</saml2:Attribute>',
  '</Attribute>',
  '<saml:AttributeValue>',
  '<AttributeValue a="b">',
  '</saml:AttributeValue>',
  '</AttributeValue>',
  '<AttributeStatement>',
  '</AttributeStatement>',
  'Name="',
  '"',
  '>',
  '<',
  ' ',
  '\n',
  'v',
  'w ',
];

/** Name pieces, so a tag can be spelled one character at a time. */
const NAME_PIECES: readonly string[] = [
  '<',
  '</',
  '>',
  '/',
  '"',
  ' ',
  'a',
  'saml:',
  'saml2:',
  'ds:',
  'Issuer',
  'NameID',
  'X509Certificate',
  'SignedInfo',
  'SignatureValue',
  'Attribute',
  'AttributeValue',
  'Name="',
  '\n',
];

/** The attribute scan's own pieces, every combination up to seven of them. */
const ATTRIBUTE_PIECES: readonly string[] = ['<Attribute', 'Name="', '"', '>', '</Attribute>', 'a'];

/** Pieces for one element family each, so most generated texts are close to a match. */
const FAMILY_PIECES: readonly (readonly string[])[] = [
  [
    '<saml:Issuer',
    '<Issuer',
    '<saml2:Issuer',
    '>',
    '</Issuer>',
    '</saml:Issuer>',
    'a',
    ' ',
    '<',
    '\n',
    'x>',
  ],
  ['<saml:NameID', '<NameID', '>', '</NameID>', '</saml2:NameID>', 'a', ' ', '<', '</', 'b>'],
  [
    '<ds:X509Certificate',
    '<X509Certificate',
    '>',
    '</X509Certificate>',
    '</ds:X509Certificate>',
    'a',
    ' ',
    '<',
    '\n',
  ],
  [
    '<ds:SignedInfo',
    '<SignedInfo',
    '>',
    '</SignedInfo>',
    '</ds:SignedInfo>',
    'a',
    ' ',
    '<SignatureValue',
    '</SignatureValue>',
    '<ds:SignatureValue',
    '</ds:SignatureValue>',
    '\n',
  ],
  [
    '<saml:Attribute',
    '<Attribute',
    'Name="',
    '"',
    '>',
    '</Attribute>',
    '</saml:Attribute>',
    'a',
    ' ',
    '<saml:AttributeValue',
    '<AttributeValue',
    '</saml:AttributeValue>',
    '</AttributeValue>',
    '<',
  ],
  [
    '<saml:Attribute Name="n">',
    '<Attribute Name="',
    '"',
    '>',
    '</Attribute>',
    '</saml:Attribute>',
    '<saml:AttributeValue>',
    '<AttributeValue',
    '</saml:AttributeValue>',
    '</AttributeValue>',
    'v',
    ' ',
  ],
];

export function samlSampleTexts(): string[] {
  return [
    ...sampleTexts(TAG_PIECES, 120_000, 14, 11),
    ...sampleTexts(NAME_PIECES, 80_000, 18, 23),
    ...allTexts(ATTRIBUTE_PIECES, 7),
    ...FAMILY_PIECES.flatMap((pieces, index) => sampleTexts(pieces, 60_000, 12, 101 + index)),
  ];
}

/** One digest over the answers `parse` gives for every text (its results are JSON-serialisable). */
export function digestOfAnswers(texts: readonly string[], parse: (xml: string) => unknown): string {
  const hash = createHash('sha256');
  for (const text of texts) hash.update(`${JSON.stringify(parse(text))}\n`);
  return hash.digest('hex');
}
