import { createHash, createSign, generateKeyPairSync, type KeyObject } from 'node:crypto';

/**
 * A throwaway identity provider for the SAML specs. Keys and certificates are
 * built when the spec runs: nothing key-shaped is committed (rules/69).
 */
export type TestIdp = {
  privateKey: KeyObject;
  /** Base64 of the DER certificate, as an `X509Certificate` element carries it. */
  certificate: string;
  /** Base64 of the bare public key: not a certificate. */
  barePublicKey: string;
  /** SHA-256 of the DER certificate, 64 lower-case hex characters. */
  fingerprint: string;
};

export type TestResponseOptions = {
  issuer?: string;
  nameId?: string;
  role?: string;
  assertionId?: string;
  certificate?: string;
  referenceUri?: string;
  digestValue?: string;
  digestMethod?: string;
  signatureMethod?: string;
  extraTransform?: string;
  /** Written inside the assertion after the attributes, and covered by the digest. */
  extraSigned?: string;
};

const SAML_NS = 'urn:oasis:names:tc:SAML:2.0:assertion';
const DSIG_NS = 'http://www.w3.org/2000/09/xmldsig#';
export const TEST_ISSUER = 'idp-one';
export const TEST_NAME_ID = 'alice@acme.test';

function derLength(length: number): number[] {
  if (length < 128) return [length];
  const bytes: number[] = [];
  for (let rest = length; rest > 0; rest >>= 8) bytes.unshift(rest & 0xff);
  return [0x80 | bytes.length, ...bytes];
}

function der(tag: number, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag, ...derLength(body.length)]), body]);
}

function selfSignedCertificate(publicKey: KeyObject, privateKey: KeyObject): Buffer {
  const algorithm = der(
    0x30,
    // sha256WithRSAEncryption
    der(0x06, Buffer.from('2a864886f70d01010b', 'hex')),
    der(0x05),
  );
  const name = der(
    0x30,
    der(0x31, der(0x30, der(0x06, Buffer.from('550403', 'hex')), der(0x0c, Buffer.from('idp')))),
  );
  const validity = der(
    0x30,
    der(0x17, Buffer.from('250101000000Z')),
    der(0x17, Buffer.from('450101000000Z')),
  );
  const toBeSigned = der(
    0x30,
    der(0x02, Buffer.from([1])),
    algorithm,
    name,
    validity,
    name,
    publicKey.export({ format: 'der', type: 'spki' }),
  );
  const signature = createSign('RSA-SHA256').update(toBeSigned).sign(privateKey);
  return der(0x30, toBeSigned, algorithm, der(0x03, Buffer.from([0]), signature));
}

export function createTestIdp(): TestIdp {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const certificate = selfSignedCertificate(publicKey, privateKey);
  return {
    privateKey,
    certificate: certificate.toString('base64'),
    barePublicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    fingerprint: createHash('sha256').update(certificate).digest('hex'),
  };
}

/** The assertion's bytes without its signature: what the digest covers. */
function assertionParts(options: TestResponseOptions): { head: string; tail: string } {
  const nameId = options.nameId ?? TEST_NAME_ID;
  const head = [
    `<saml:Assertion xmlns:saml="${SAML_NS}" ID="${options.assertionId ?? '_a1'}" Version="2.0">`,
    `<saml:Issuer>${options.issuer ?? TEST_ISSUER}</saml:Issuer>`,
  ].join('');
  const tail = [
    `<saml:Subject><saml:NameID>${nameId}</saml:NameID></saml:Subject>`,
    '<saml:AttributeStatement>',
    `<saml:Attribute Name="email"><saml:AttributeValue>${nameId}</saml:AttributeValue></saml:Attribute>`,
    `<saml:Attribute Name="role"><saml:AttributeValue>${options.role ?? 'MEMBER'}</saml:AttributeValue></saml:Attribute>`,
    '</saml:AttributeStatement>',
    options.extraSigned ?? '',
    '</saml:Assertion>',
  ].join('');
  return { head, tail };
}

export function signatureElement(idp: TestIdp, options: TestResponseOptions = {}): string {
  const { head, tail } = assertionParts(options);
  const digest =
    options.digestValue ?? createHash('sha256').update(`${head}${tail}`).digest('base64');
  const signedInfo = [
    `<ds:SignedInfo xmlns:ds="${DSIG_NS}">`,
    '<ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"></ds:CanonicalizationMethod>',
    `<ds:SignatureMethod Algorithm="${options.signatureMethod ?? 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256'}"></ds:SignatureMethod>`,
    `<ds:Reference URI="${options.referenceUri ?? `#${options.assertionId ?? '_a1'}`}">`,
    '<ds:Transforms>',
    `<ds:Transform Algorithm="${DSIG_NS}enveloped-signature"></ds:Transform>`,
    `<ds:Transform Algorithm="${options.extraTransform ?? 'http://www.w3.org/2001/10/xml-exc-c14n#'}"></ds:Transform>`,
    '</ds:Transforms>',
    `<ds:DigestMethod Algorithm="${options.digestMethod ?? 'http://www.w3.org/2001/04/xmlenc#sha256'}"></ds:DigestMethod>`,
    `<ds:DigestValue>${digest}</ds:DigestValue>`,
    '</ds:Reference>',
    '</ds:SignedInfo>',
  ].join('');
  const value = createSign('RSA-SHA256').update(signedInfo).sign(idp.privateKey).toString('base64');
  return [
    `<ds:Signature xmlns:ds="${DSIG_NS}">`,
    signedInfo,
    `<ds:SignatureValue>${value}</ds:SignatureValue>`,
    `<ds:KeyInfo><ds:X509Data><ds:X509Certificate>${options.certificate ?? idp.certificate}</ds:X509Certificate></ds:X509Data></ds:KeyInfo>`,
    '</ds:Signature>',
  ].join('');
}

export function signedAssertion(idp: TestIdp, options: TestResponseOptions = {}): string {
  const { head, tail } = assertionParts(options);
  return `${head}${signatureElement(idp, options)}${tail}`;
}

export function wrapInResponse(body: string, issuer: string = TEST_ISSUER): string {
  return [
    '<?xml version="1.0"?>',
    `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="${SAML_NS}">`,
    `<saml:Issuer>${issuer}</saml:Issuer>`,
    body,
    '</samlp:Response>',
  ].join('');
}

export function signedResponse(idp: TestIdp, options: TestResponseOptions = {}): string {
  return wrapInResponse(signedAssertion(idp, options), options.issuer);
}
