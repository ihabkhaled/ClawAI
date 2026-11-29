import { createSign, generateKeyPairSync } from 'node:crypto';

import { elapsedMs } from '../../../../common/utilities/__tests__/text-samples.helper';
import { parseSamlResponse, verifySamlSignature } from '../saml-verifier.utility';
import { digestOfAnswers, samlSampleTexts } from './saml-samples.helper';

function encode(xml: string): string {
  return Buffer.from(xml, 'utf8').toString('base64');
}

/** What the verifier reads out of a response, as plain data. */
function answers(xml: string): unknown {
  const { issuer, nameId, x509, signedInfo, signatureValue, attributes } = parseSamlResponse(
    encode(xml),
  );
  return { issuer, nameId, x509, signedInfo, signatureValue, attributes };
}

// A response shaped as the mock IdP (qa/saml-mock-idp.mjs) builds it.
const SIGNED_INFO =
  '<ds:SignedInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:Reference URI=""/></ds:SignedInfo>';

function responseXml(signatureValue: string, certificate: string): string {
  return [
    '<?xml version="1.0"?><samlp:Response xmlns:samlp="urn:p" xmlns:saml="urn:a">',
    '<saml:Issuer> idp-one </saml:Issuer>',
    '<saml:Subject><saml:NameID>alice@acme.test</saml:NameID></saml:Subject>',
    '<saml:AttributeStatement>',
    '<saml:Attribute Name="email"><saml:AttributeValue>alice@acme.test</saml:AttributeValue></saml:Attribute>',
    '<saml:Attribute Name="groups"><saml:AttributeValue> a </saml:AttributeValue><saml:AttributeValue>b</saml:AttributeValue></saml:Attribute>',
    '<saml:Attribute Name="empty"></saml:Attribute>',
    '</saml:AttributeStatement>',
    `<ds:Signature xmlns:ds="d">${SIGNED_INFO}<ds:SignatureValue>${signatureValue}</ds:SignatureValue>`,
    `<ds:KeyInfo><ds:X509Data><ds:X509Certificate>${certificate}</ds:X509Certificate></ds:X509Data></ds:KeyInfo>`,
    '</ds:Signature></samlp:Response>',
  ].join('');
}

describe('parseSamlResponse', () => {
  it('reads a response as the regular expressions did', () => {
    expect(answers(responseXml('AAAA\nBBBB', 'MIIB\n CCCC'))).toEqual({
      issuer: 'idp-one',
      nameId: 'alice@acme.test',
      x509: 'MIIBCCCC',
      signedInfo: SIGNED_INFO,
      signatureValue: 'AAAABBBB',
      attributes: [
        { name: 'email', values: ['alice@acme.test'] },
        { name: 'groups', values: ['a', 'b'] },
        { name: 'empty', values: [] },
      ],
    });
  });

  it('reads nothing from text that is not a response', () => {
    expect(answers('')).toEqual({
      issuer: null,
      nameId: null,
      x509: null,
      signedInfo: null,
      signatureValue: null,
      attributes: [],
    });
    expect(answers('<Issuer></Issuer><Issuer>a<b></Issuer><Issuer>x')).toEqual(
      expect.objectContaining({ issuer: null }),
    );
  });

  // Spellings the expressions accepted, kept as they were: another prefix on the closing tag, a
  // name followed by more name characters, a first opening tag that fails and a later one that
  // does not, and an attribute name that holds a `>`.
  it.each([
    ['<Issuer>a</saml2:Issuer>', { issuer: 'a' }],
    ['<IssuerX y="1">a</Issuer>', { issuer: 'a' }],
    ['<Issuer></Issuer><saml:Issuer>b</saml:Issuer>', { issuer: 'b' }],
    ['<Issuer>a<i/></Issuer><Issuer>c</Issuer>', { issuer: 'c' }],
    ['<saml:NameID>\n n \n</saml:NameID>', { nameId: 'n' }],
    ['<Attribute Name="a>b">v</Attribute>', { attributes: [{ name: 'a>b', values: [] }] }],
    ['<Attribute Name="a" Name="b">x</Attribute>', { attributes: [{ name: 'b', values: [] }] }],
    [
      '<AttributeName="a"><AttributeValue>v</AttributeValue></Attribute>',
      { attributes: [{ name: 'a', values: ['v'] }] },
    ],
  ])('reads %j', (xml, expected) => {
    expect(answers(xml)).toEqual(expect.objectContaining(expected));
  });

  // The answers of the former expressions on 895,923 generated texts (every text of up to seven
  // attribute pieces, and seeded texts built from tags, names and one element family each),
  // folded into one digest when the expressions were replaced (2026-11-29). Seven fields per
  // text; the scan must give every one of them again.
  it('answers as the former expressions on 895,923 generated texts', () => {
    const texts = samlSampleTexts();
    expect(texts).toHaveLength(895_923);
    expect(digestOfAnswers(texts, answers)).toBe(
      '61c62d81b9dcdf9a7a364961c9f85d7824a602e948692b63b14c762282606797',
    );
  });
});

// The callback that posts a response is public and its body may be about 100 kB (base64), and the
// former expressions held the thread for minutes on these (60,000 characters of an Attribute
// opening tag with a Name: 75 seconds; repeated opening tags of any other element: 0.1 to 0.4
// seconds at 60,000 and the square of that at 200,000).
describe('parseSamlResponse on hostile responses', () => {
  const size = 200_000;
  const repeated = (piece: string, prefix = '', suffix = ''): string =>
    `${prefix}${piece.repeat(Math.ceil(size / piece.length))}${suffix}`;

  it.each([
    ['opening tags of Issuer', repeated('<Issuer')],
    ['opening tags of saml2:NameID', repeated('<saml2:NameID')],
    ['opening tags of X509Certificate', repeated('<X509Certificate')],
    ['Issuer tags that each hold text and no closing tag', repeated('<Issuer>a')],
    ['opening tags of SignedInfo', repeated('<SignedInfo')],
    ['SignedInfo tags and no closing tag', repeated('<SignedInfo>')],
    ['SignatureValue tags and no closing tag', repeated('<SignatureValue>')],
    ['opening tags of Attribute', repeated('<Attribute')],
    ['Attribute tags with a Name and no end', repeated('<Attribute Name="a"')],
    ['Attribute tags with a Name and no closing tag', repeated('<Attribute Name="a">')],
    [
      'Attribute tags with a Name, closed once at the end',
      repeated('<Attribute Name="a"', '', '></Attribute>'),
    ],
    ['Attribute tags that name themselves many times', `<Attribute ${'Name="a" '.repeat(25_000)}>`],
    ['Name markers with an empty name', repeated('<Attribute Name=""')],
    [
      'AttributeValue tags in one attribute',
      repeated('<AttributeValue>', '<Attribute Name="n">', '</Attribute>'),
    ],
    [
      'AttributeValue opening tags in one attribute',
      repeated('<AttributeValue', '<Attribute Name="n">', '></Attribute>'),
    ],
    ['closing tags only', repeated('</Issuer></Attribute></SignedInfo>')],
  ])('reads 200,000 characters of %s in under 500 ms', (_name, xml) => {
    const encoded = encode(xml);
    expect(elapsedMs(parseSamlResponse, encoded)).toBeLessThan(500);
  });

  // One far `>` and thousands of `Name="` markers: the first review pass found the attribute scan
  // searching to that `>` once per marker (1,000,000 characters took 1.3 seconds, 3,200,000
  // took 13 seconds; measured 2026-11-29), so these run at five times the usual size.
  it.each([
    ['names and one far >', `<Attribute ${'Name="a"'.repeat(125_000)}>`],
    [
      'names, one far > and a closing tag at the start',
      `</Attribute><Attribute ${'Name="a"'.repeat(125_000)}>`,
    ],
    ['half-written names and one far >', `<Attribute ${'Name="'.repeat(166_000)}>`],
    ['names with a quote and no end', `<Attribute ${'Name="a '.repeat(140_000)}>`],
  ])('reads 1,000,000 characters of %s in under 500 ms', (_name, xml) => {
    const encoded = encode(xml);
    expect(elapsedMs(parseSamlResponse, encoded)).toBeLessThan(500);
  });

  it('reads many complete attributes in one pass', () => {
    const block =
      '<saml:Attribute Name="n"><saml:AttributeValue>v</saml:AttributeValue></saml:Attribute>';
    const parsed = parseSamlResponse(encode(block.repeat(2_500)));
    expect(parsed.attributes).toHaveLength(2_500);
    expect(parsed.attributes[2_499]).toEqual({ name: 'n', values: ['v'] });
    expect(elapsedMs(parseSamlResponse, encode(block.repeat(2_500)))).toBeLessThan(500);
  });
});

describe('verifySamlSignature', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const certificate = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  const signer = createSign('RSA-SHA256');
  signer.update(SIGNED_INFO);
  signer.end();
  const signature = signer.sign(privateKey).toString('base64');

  it('accepts a response whose SignedInfo was signed by the key it carries', () => {
    const parsed = parseSamlResponse(encode(responseXml(signature, certificate)));
    expect(verifySamlSignature(parsed, 'idp-one')).toEqual({
      ok: true,
      nameId: 'alice@acme.test',
      attributes: [
        { name: 'email', values: ['alice@acme.test'] },
        { name: 'groups', values: ['a', 'b'] },
        { name: 'empty', values: [] },
      ],
    });
  });

  it('refuses another issuer and a changed SignedInfo', () => {
    const parsed = parseSamlResponse(encode(responseXml(signature, certificate)));
    expect(verifySamlSignature(parsed, 'idp-two')).toEqual({
      ok: false,
      reason: 'issuer_mismatch',
    });
    const forged = parseSamlResponse(
      encode(responseXml(signature, certificate).replace('URI=""', 'URI="#x"')),
    );
    expect(verifySamlSignature(forged, 'idp-one')).toEqual({
      ok: false,
      reason: 'signature_invalid',
    });
  });
});
