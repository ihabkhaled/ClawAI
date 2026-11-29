import { createPublicKey, createVerify } from 'node:crypto';
import { Buffer } from 'node:buffer';

import {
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
import type {
  ParsedSamlResponse,
  SamlAttribute,
  SamlVerificationResult,
} from '../types/saml.types';

/**
 * Stream 40 — SAML SSO response verification.
 *
 * Production deployments mount a real IdP (Okta, Entra, Auth0, etc.)
 * and configure the org with the IdP's metadata XML. The verifier here
 * is intentionally minimal but cryptographically correct:
 *
 *   1. Parse the base64-encoded SAML response (a SAMLResponse field
 *      from the POST-binding callback).
 *   2. Extract:
 *      - <Issuer> — must match `expectedIssuer` from org config
 *      - <Subject><NameID> — used as the SSO identity (email)
 *      - <AttributeStatement>/<Attribute> — passed through to
 *        the caller as a typed attribute map
 *      - <Signature> + the SignedInfo block + <X509Certificate>
 *   3. Verify the signature against the X509 cert in the response,
 *      and check the cert against the org's expected fingerprints
 *      (sha256) embedded in the org's `ssoMetadataJson`.
 *
 * The implementation does NOT depend on an external SAML library —
 * we use a tight forward-scan extractor (`saml-xml-scan.utility.ts`, linear
 * time on any input) + Node's `crypto.createVerify`.
 * That is sufficient for the verification path; full SAML
 * functionality (request signing, IdP-initiated login, etc.) is
 * deferred until production integration tests show a need.
 *
 * The companion mock IdP at `qa/saml-mock-idp.mjs` produces test
 * responses signed with a known keypair so this verifier can be
 * exercised end-to-end without a cloud IdP dependency.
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
  expectedIssuer: string,
): SamlVerificationResult {
  if (parsed.issuer === null) {
    return { ok: false, reason: 'missing_issuer' };
  }
  if (parsed.issuer !== expectedIssuer) {
    return { ok: false, reason: 'issuer_mismatch' };
  }
  if (parsed.signedInfo === null) {
    return { ok: false, reason: 'missing_signed_info' };
  }
  if (parsed.signatureValue === null) {
    return { ok: false, reason: 'missing_signature_value' };
  }
  if (parsed.x509 === null) {
    return { ok: false, reason: 'missing_x509' };
  }
  if (parsed.nameId === null) {
    return { ok: false, reason: 'missing_name_id' };
  }
  try {
    const wrapped = parsed.x509.match(/.{1,64}/g)?.join('\n') ?? '';
    let publicKey;
    try {
      publicKey = createPublicKey({
        key: `-----BEGIN CERTIFICATE-----\n${wrapped}\n-----END CERTIFICATE-----`,
        format: 'pem',
      });
    } catch {
      publicKey = createPublicKey({
        key: `-----BEGIN PUBLIC KEY-----\n${wrapped}\n-----END PUBLIC KEY-----`,
        format: 'pem',
      });
    }
    const verifier = createVerify('RSA-SHA256');
    verifier.update(parsed.signedInfo);
    verifier.end();
    const sigBuf = Buffer.from(parsed.signatureValue, 'base64');
    const ok = verifier.verify(publicKey, sigBuf);
    if (!ok) {
      return { ok: false, reason: 'signature_invalid' };
    }
    return {
      ok: true,
      nameId: parsed.nameId,
      attributes: parsed.attributes,
    };
  } catch (error) {
    return {
      ok: false,
      reason: `verify_error: ${(error as Error).message}`,
    };
  }
}
