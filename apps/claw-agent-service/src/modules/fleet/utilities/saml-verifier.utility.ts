import { createHash, createVerify, type KeyObject, X509Certificate } from 'node:crypto';
import { Buffer } from 'node:buffer';

import {
  SAML_FINGERPRINT_PATTERN,
  SAML_ISSUER_ELEMENT,
  SAML_NAME_ID_ELEMENT,
  SAML_SIGNATURE_VALUE_ELEMENT,
  SAML_SIGNED_INFO_ELEMENT,
  SAML_X509_CERTIFICATE_ELEMENT,
} from '../constants/saml.constants';
import {
  findAttributeBlocks,
  findAttributeValues,
  findElement,
  findElementText,
} from './saml-xml-scan.utility';
import { normalizeFingerprint } from './saml-fingerprint.utility';
import { readSignedAssertion } from './saml-signed-assertion.utility';
import type {
  OrgSsoMetadata,
  ParsedSamlResponse,
  SamlAttribute,
  SamlRefusal,
  SamlSignedAssertion,
  SamlVerificationResult,
} from '../types/saml.types';

/**
 * Stream 40 — SAML SSO response verification.
 *
 * The verifier refuses unless all of these hold, and says which one failed:
 *
 *   1. The response and its signed assertion name `expectedIssuer`.
 *   2. The organization saved at least one certificate fingerprint, and the
 *      response carries an X509 certificate whose SHA-256 fingerprint is one of
 *      them. The key in a response proves nothing by itself, and a bare public
 *      key is not a certificate.
 *   3. `SignedInfo` is signed (RSA-SHA256) by that certificate's key.
 *   4. The SHA-256 `DigestValue` inside `SignedInfo` is the digest of the
 *      assertion with its signature cut out, and the NameID and attributes
 *      returned are read from inside those bytes only
 *      (`saml-signed-assertion.utility.ts`).
 *
 * **There is no XML canonicalization (exclusive C14N).** `SignedInfo` and the
 * assertion are checked over the bytes as received, so a response is accepted
 * only when its identity provider sends both already in the form it signed. Any
 * other response is refused (`signature_invalid` or
 * `assertion_digest_mismatch`): fail closed. No real identity provider has been
 * verified against this. Conditions (`NotOnOrAfter`, audience, recipient,
 * `InResponseTo`) and replay are NOT checked either, so nothing may create a
 * session from the result until they are.
 *
 * The reading is forward-only and linear on any input, with no external SAML
 * library. `qa/saml-mock-idp.mjs` produces test responses.
 */

export function parseSamlResponse(samlResponseBase64: string): ParsedSamlResponse {
  const xml = Buffer.from(samlResponseBase64, 'base64').toString('utf8');
  const issuer = findElementText(xml, SAML_ISSUER_ELEMENT)?.trim() ?? null;
  const nameId = findElementText(xml, SAML_NAME_ID_ELEMENT)?.trim() ?? null;
  const x509 = findElementText(xml, SAML_X509_CERTIFICATE_ELEMENT)?.replaceAll(/\s+/g, '') ?? null;
  const signedInfoAt = findElement(xml, SAML_SIGNED_INFO_ELEMENT, 0);
  const signedInfo = signedInfoAt === null ? null : xml.slice(signedInfoAt.start, signedInfoAt.end);
  const signatureAt = findElement(xml, SAML_SIGNATURE_VALUE_ELEMENT, 0);
  const signatureValue =
    signatureAt === null
      ? null
      : xml.slice(signatureAt.innerStart, signatureAt.innerEnd).replaceAll(/\s+/g, '');
  const attributes = parseAttributes(xml);
  return { xml, issuer, nameId, x509, signedInfo, signatureValue, attributes };
}

function parseAttributes(xml: string): SamlAttribute[] {
  return findAttributeBlocks(xml).map((block) => ({
    name: block.name,
    values: findAttributeValues(block.inner),
  }));
}

export function verifySamlSignature(
  parsed: ParsedSamlResponse,
  trust: OrgSsoMetadata,
): SamlVerificationResult {
  if (parsed.issuer === null) return refuse('missing_issuer');
  if (parsed.issuer !== trust.expectedIssuer) return refuse('issuer_mismatch');
  const trusted = trustedFingerprints(trust.acceptedFingerprintsSha256);
  if (trusted.size === 0) return refuse('no_trusted_certificate_configured');
  const read = readSignedAssertion(parsed.xml);
  if (!read.ok) return read;
  const { assertion } = read;
  return assertion.issuer !== trust.expectedIssuer
    ? refuse('issuer_mismatch')
    : verifyAssertion(assertion, trusted);
}

function refuse(reason: string): SamlRefusal {
  return { ok: false, reason };
}

/** The usable fingerprints of the stored metadata. Stored JSON is not trusted to be well formed. */
function trustedFingerprints(stored: unknown): ReadonlySet<string> {
  const entries: unknown[] = Array.isArray(stored) ? stored : [];
  return new Set(
    entries
      .filter((entry): entry is string => typeof entry === 'string')
      .map((entry) => normalizeFingerprint(entry))
      .filter((entry) => SAML_FINGERPRINT_PATTERN.test(entry)),
  );
}

function verifyAssertion(
  assertion: SamlSignedAssertion,
  trusted: ReadonlySet<string>,
): SamlVerificationResult {
  let certificate: X509Certificate;
  let publicKey: KeyObject;
  try {
    certificate = new X509Certificate(Buffer.from(assertion.certificate, 'base64'));
    publicKey = certificate.publicKey;
  } catch {
    return refuse('certificate_invalid');
  }
  const presented = createHash('sha256').update(certificate.raw).digest('hex');
  if (!trusted.has(presented)) return refuse('certificate_not_trusted');
  if (publicKey.asymmetricKeyType !== 'rsa') return refuse('certificate_invalid');
  if (!isSignedBy(assertion, publicKey)) return refuse('signature_invalid');
  const digest = createHash('sha256').update(assertion.signedXml, 'utf8').digest('base64');
  return digest !== assertion.digestValue
    ? refuse('assertion_digest_mismatch')
    : { ok: true, nameId: assertion.nameId, attributes: assertion.attributes };
}

function isSignedBy(assertion: SamlSignedAssertion, publicKey: KeyObject): boolean {
  return createVerify('RSA-SHA256')
    .update(assertion.signedInfoXml, 'utf8')
    .verify(publicKey, Buffer.from(assertion.signatureValue, 'base64'));
}
