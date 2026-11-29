import { elapsedMs } from '../../../../common/utilities/__tests__/text-samples.helper';
import { setOrgSsoMetadataSchema } from '../../dto/saml.dto';
import { parseSamlResponse, verifySamlSignature } from '../saml-verifier.utility';
import {
  createTestIdp,
  signatureElement,
  signedAssertion,
  signedResponse,
  TEST_ISSUER,
  TEST_NAME_ID,
  wrapInResponse,
} from './saml-test-idp.helper';
import type { SamlVerificationResult } from '../../types/saml.types';

const idp = createTestIdp();
const attacker = createTestIdp();

function verify(
  xml: string,
  accepted: string[] | undefined = [idp.fingerprint],
  issuer: string = TEST_ISSUER,
): SamlVerificationResult {
  return verifySamlSignature(parseSamlResponse(Buffer.from(xml, 'utf8').toString('base64')), {
    expectedIssuer: issuer,
    acceptedFingerprintsSha256: accepted,
  });
}

function refused(reason: string): SamlVerificationResult {
  return { ok: false, reason };
}

/** 'AB:CD:…', as `openssl x509 -fingerprint -sha256` prints it. */
function colonSpelling(fingerprint: string): string {
  return (fingerprint.toUpperCase().match(/.{2}/g) ?? []).join(':');
}

describe('verifySamlSignature: a good response', () => {
  it('returns the signed NameID and attributes', () => {
    expect(verify(signedResponse(idp))).toEqual({
      ok: true,
      nameId: TEST_NAME_ID,
      attributes: [
        { name: 'email', values: [TEST_NAME_ID] },
        { name: 'role', values: ['MEMBER'] },
      ],
    });
  });

  it.each([
    ['colons and capitals', colonSpelling(idp.fingerprint)],
    ['capitals', idp.fingerprint.toUpperCase()],
    ['spaces', (idp.fingerprint.match(/.{2}/g) ?? []).join(' ')],
  ])('accepts a stored fingerprint written with %s', (_name, spelled) => {
    expect(verify(signedResponse(idp), [spelled]).ok).toBe(true);
  });

  it('accepts when the right fingerprint is one of several (certificate rotation)', () => {
    expect(verify(signedResponse(idp), [attacker.fingerprint, idp.fingerprint]).ok).toBe(true);
  });
});

describe('verifySamlSignature: the key must be the organization’s', () => {
  it('refuses a response an attacker signed with their own key and certificate', () => {
    const forged = signedResponse(attacker, { nameId: 'owner@acme.test', role: 'ADMIN' });
    expect(verify(forged)).toEqual(refused('certificate_not_trusted'));
  });

  it.each([
    ['no list', undefined],
    ['an empty list', [] as string[]],
    ['entries that are not fingerprints', ['', 'abc', 'not-a-fingerprint']],
  ])('refuses everything when the organization saved %s', (_name, accepted) => {
    const parsed = parseSamlResponse(Buffer.from(signedResponse(idp)).toString('base64'));
    expect(
      verifySamlSignature(parsed, {
        expectedIssuer: TEST_ISSUER,
        acceptedFingerprintsSha256: accepted,
      }),
    ).toEqual(refused('no_trusted_certificate_configured'));
  });

  it('refuses stored metadata whose list is not a list', () => {
    const parsed = parseSamlResponse(Buffer.from(signedResponse(idp)).toString('base64'));
    expect(
      verifySamlSignature(parsed, {
        expectedIssuer: TEST_ISSUER,
        acceptedFingerprintsSha256: idp.fingerprint as unknown as string[],
      }),
    ).toEqual(refused('no_trusted_certificate_configured'));
  });

  it('refuses a bare public key, even when its own hash is saved', async () => {
    const { createHash } = await import('node:crypto');
    const spkiHash = createHash('sha256')
      .update(Buffer.from(idp.barePublicKey, 'base64'))
      .digest('hex');
    const xml = signedResponse(idp, { certificate: idp.barePublicKey });
    expect(verify(xml, [idp.fingerprint, spkiHash])).toEqual(refused('certificate_invalid'));
  });

  it('refuses the trusted certificate beside another key’s signature', () => {
    const xml = signedResponse(attacker, { certificate: idp.certificate });
    expect(verify(xml)).toEqual(refused('signature_invalid'));
  });

  it('refuses another issuer', () => {
    expect(verify(signedResponse(idp), [idp.fingerprint], 'idp-two')).toEqual(
      refused('issuer_mismatch'),
    );
  });

  it('refuses an assertion of another issuer inside a response that names this one', () => {
    const xml = wrapInResponse(signedAssertion(idp, { issuer: 'idp-two' }));
    expect(verify(xml)).toEqual(refused('issuer_mismatch'));
  });
});

describe('verifySamlSignature: the signature must cover what is returned', () => {
  const good = signedResponse(idp);

  it('refuses a NameID changed after signing', () => {
    const tampered = good.replace(`<saml:NameID>${TEST_NAME_ID}`, '<saml:NameID>owner@acme.test');
    expect(tampered).not.toBe(good);
    expect(verify(tampered)).toEqual(refused('assertion_digest_mismatch'));
  });

  it('refuses an attribute changed after signing', () => {
    const tampered = good.replace('>MEMBER<', '>ADMIN<');
    expect(tampered).not.toBe(good);
    expect(verify(tampered)).toEqual(refused('assertion_digest_mismatch'));
  });

  it('refuses a real signature moved onto a forged assertion', () => {
    // The attacker keeps the identity provider's Signature element whole and writes the rest.
    const real = signatureElement(idp);
    const forged = signedAssertion(attacker, { nameId: 'owner@acme.test' }).replace(
      /<ds:Signature [\s\S]*<\/ds:Signature>/,
      () => real,
    );
    expect(verify(wrapInResponse(forged))).toEqual(refused('assertion_digest_mismatch'));
  });

  it('refuses a reused signature whose digest is a placeholder', () => {
    expect(verify(signedResponse(idp, { digestValue: 'placeholder' }))).toEqual(
      refused('assertion_digest_mismatch'),
    );
  });

  const forgedAssertion = [
    '<saml:Assertion ID="_evil"><saml:Issuer>idp-one</saml:Issuer>',
    '<saml:Subject><saml:NameID>owner@acme.test</saml:NameID></saml:Subject></saml:Assertion>',
  ].join('');

  it.each([
    [
      'a forged assertion before the signed one',
      wrapInResponse(forgedAssertion + signedAssertion(idp)),
    ],
    [
      'a forged assertion after the signed one',
      wrapInResponse(signedAssertion(idp) + forgedAssertion),
    ],
    [
      'the signed assertion hidden inside a forged one',
      wrapInResponse(
        forgedAssertion.replace('</saml:Assertion>', `${signedAssertion(idp)}</saml:Assertion>`),
      ),
    ],
    [
      'a NameID outside the assertion',
      wrapInResponse(
        `<saml:Subject><saml:NameID>owner@acme.test</saml:NameID></saml:Subject>${signedAssertion(idp)}`,
      ),
    ],
    ['a second Signature', wrapInResponse(signedAssertion(idp) + signatureElement(idp))],
    ['no assertion', wrapInResponse(signatureElement(idp))],
    [
      'a second NameID inside the assertion',
      signedResponse(idp, {
        extraSigned: '<saml:Advice><saml:NameID>x@y.test</saml:NameID></saml:Advice>',
      }),
    ],
    [
      'a repeated ID',
      wrapInResponse(`<samlp:Extensions ID="_a1"></samlp:Extensions>${signedAssertion(idp)}`),
    ],
    ['a Reference to the whole document', signedResponse(idp, { referenceUri: '' })],
    ['a Reference to another element', signedResponse(idp, { referenceUri: '#_other' })],
    [
      'an unknown transform',
      signedResponse(idp, { extraTransform: 'http://www.w3.org/TR/1999/REC-xslt-19991116' }),
    ],
    [
      'a SHA-1 digest',
      signedResponse(idp, { digestMethod: 'http://www.w3.org/2000/09/xmldsig#sha1' }),
    ],
    [
      'a SHA-1 signature method',
      signedResponse(idp, { signatureMethod: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1' }),
    ],
    ['a comment', signedResponse(idp, { nameId: 'owner@acme.test<!---->.evil.test' })],
    ['CDATA', signedResponse(idp, { extraSigned: '<![CDATA[<saml:NameID>x</saml:NameID>]]>' })],
    ['a DOCTYPE', `<!DOCTYPE r []>${good.replace('<?xml version="1.0"?>', '')}`],
    ['a processing instruction', signedResponse(idp, { extraSigned: '<?evil ?>' })],
    [
      'a > inside an attribute value',
      signedResponse(idp, { extraSigned: '<saml:Advice Note="a>b"></saml:Advice>' }),
    ],
    [
      'an attribute written twice',
      signedResponse(idp, { extraSigned: '<saml:Advice A="1" A="2"></saml:Advice>' }),
    ],
    ['a tag that is never closed', good.replace('</samlp:Response>', '')],
    ['text after the root element', `${good}trailing`],
    ['a second root element', `${good}<x></x>`],
    ['an entity in the NameID', signedResponse(idp, { nameId: 'a&amp;b@acme.test' })],
  ])('refuses %s', (_name, xml) => {
    const result = verify(xml);
    expect(result.ok).toBe(false);
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/^unsupported_response:/) });
  });
});

describe('verifySamlSignature on hostile responses', () => {
  const head = '<saml:Issuer>idp-one</saml:Issuer><saml:NameID>n</saml:NameID>';
  const signaturePieces =
    '<ds:SignedInfo></ds:SignedInfo><ds:SignatureValue>a</ds:SignatureValue><ds:X509Certificate>a</ds:X509Certificate>';
  const base = `<r>${head}${signaturePieces}`;

  it.each([
    ['nested elements', `${base}${'<a>'.repeat(100_000)}`],
    ['many siblings', `${base}${'<a></a>'.repeat(100_000)}</r>`],
    ['one tag of many attributes', `${base}<a ${'b="1" '.repeat(100_000)}></a></r>`],
    ['one tag of spaces', `${base}<a${' '.repeat(1_000_000)}!></a></r>`],
    ['a name of one million characters', `${base}<${'a:'.repeat(500_000)}></r>`],
    ['an attribute with no end', `${base}<a b="${'x'.repeat(1_000_000)}></a></r>`],
  ])('refuses %s in under 500 ms', (_name, xml) => {
    let result: SamlVerificationResult | undefined;
    expect(elapsedMs((value: string) => void (result = verify(value)), xml)).toBeLessThan(500);
    expect(result?.ok).toBe(false);
  });
});

describe('setOrgSsoMetadataSchema fingerprints', () => {
  it('stores every accepted spelling as 64 lower-case hex characters', () => {
    const parsed = setOrgSsoMetadataSchema.parse({
      expectedIssuer: 'i',
      acceptedFingerprintsSha256: [colonSpelling(idp.fingerprint), idp.fingerprint.toUpperCase()],
    });
    expect(parsed.acceptedFingerprintsSha256).toEqual([idp.fingerprint, idp.fingerprint]);
  });

  it.each(['abc', 'z'.repeat(64), `${'a'.repeat(64)}00`, 'a'.repeat(5000)])(
    'refuses %j as a fingerprint',
    (value) => {
      expect(
        setOrgSsoMetadataSchema.safeParse({
          expectedIssuer: 'i',
          acceptedFingerprintsSha256: [value],
        }).success,
      ).toBe(false);
    },
  );
});
