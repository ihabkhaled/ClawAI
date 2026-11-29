import {
  SAML_ALLOWED_TRANSFORMS,
  SAML_DIGEST_METHOD_SHA256,
  SAML_ID_ATTRIBUTES,
  SAML_SIGNATURE_METHOD_RSA_SHA256,
} from '../constants/saml.constants';
import { readStrictXml } from './saml-strict-xml.utility';
import type {
  SamlAssertionReading,
  SamlAttribute,
  SamlRefusal,
  SamlSignatureParts,
  StrictXmlElement,
} from '../types/saml.types';

/**
 * Finds the one signed assertion of a response and refuses every shape in which
 * what is signed and what is read could differ (XML signature wrapping): one
 * `Assertion`, one `Signature` directly inside it, one `Reference` to that
 * assertion's own unique ID, one `NameID` under its `Subject`. Identity and
 * attributes come from inside the assertion and outside the signature, which is
 * exactly the bytes the digest covers.
 */
export function readSignedAssertion(xml: string): SamlAssertionReading {
  const elements = readStrictXml(xml);
  if (elements === null) return unsupported('xml');
  const assertion = only(elements, 'Assertion');
  if (assertion === null) return unsupported('assertion_count');
  const parts = readSignature(xml, elements, assertion);
  if ('ok' in parts) return parts;
  const nameId = readNameId(xml, elements, assertion);
  if (nameId === null) return unsupported('name_id');
  const issuer = only(assertion.children, 'Issuer');
  if (issuer === null) return unsupported('issuer');
  const { signature, signedInfo } = parts;
  return {
    ok: true,
    assertion: {
      signedXml: `${xml.slice(assertion.start, signature.start)}${xml.slice(signature.end, assertion.end)}`,
      signedInfoXml: xml.slice(signedInfo.start, signedInfo.end),
      signatureValue: parts.signatureValue,
      certificate: parts.certificate,
      digestValue: parts.digestValue,
      issuer: textOf(xml, issuer),
      nameId,
      attributes: readAttributeStatements(xml, assertion),
    },
  };
}

function unsupported(what: string): SamlRefusal {
  return { ok: false, reason: `unsupported_response:${what}` };
}

/** The only element with this local name in `elements`, or null for none or several. */
function only(elements: readonly StrictXmlElement[], localName: string): StrictXmlElement | null {
  const found = elements.filter((element) => element.localName === localName);
  return found.length === 1 ? (found[0] ?? null) : null;
}

/** The only element with this name in the whole document, if `parent` holds it. */
function onlyChild(
  elements: readonly StrictXmlElement[],
  localName: string,
  parent: StrictXmlElement,
): StrictXmlElement | null {
  const found = only(elements, localName);
  return found?.parent === parent ? found : null;
}

function textOf(xml: string, element: StrictXmlElement): string {
  return xml.slice(element.openEnd, element.closeStart).trim();
}

function readSignature(
  xml: string,
  elements: readonly StrictXmlElement[],
  assertion: StrictXmlElement,
): SamlSignatureParts | SamlRefusal {
  const signature = onlyChild(elements, 'Signature', assertion);
  if (signature === null) return unsupported('signature');
  const signedInfo = onlyChild(elements, 'SignedInfo', signature);
  const value = onlyChild(elements, 'SignatureValue', signature);
  const certificate = only(elements, 'X509Certificate');
  if (signedInfo === null || value === null) return unsupported('signature');
  if (certificate === null || !isInside(certificate, signature)) return unsupported('key_info');
  const method = onlyChild(elements, 'SignatureMethod', signedInfo);
  if (method?.attributes.get('Algorithm') !== SAML_SIGNATURE_METHOD_RSA_SHA256) {
    return unsupported('signature_method');
  }
  const digestValue = readReference(xml, elements, assertion, signedInfo);
  if (typeof digestValue !== 'string') return digestValue;
  return {
    signature,
    signedInfo,
    signatureValue: textOf(xml, value).replaceAll(/\s+/g, ''),
    certificate: textOf(xml, certificate).replaceAll(/\s+/g, ''),
    digestValue,
  };
}

/** The digest of the one reference, which must name the assertion and nothing else. */
function readReference(
  xml: string,
  elements: readonly StrictXmlElement[],
  assertion: StrictXmlElement,
  signedInfo: StrictXmlElement,
): string | SamlRefusal {
  const reference = onlyChild(elements, 'Reference', signedInfo);
  if (reference === null) return unsupported('reference');
  const id = assertion.attributes.get('ID') ?? '';
  if (id === '' || reference.attributes.get('URI') !== `#${id}`) return unsupported('reference');
  if (countId(elements, id) !== 1) return unsupported('duplicate_id');
  const transforms = elements.filter((element) => element.localName === 'Transform');
  const known = transforms.every(
    (transform) =>
      isInside(transform, reference) &&
      SAML_ALLOWED_TRANSFORMS.includes(transform.attributes.get('Algorithm') ?? ''),
  );
  if (!known) return unsupported('transform');
  const method = onlyChild(elements, 'DigestMethod', reference);
  if (method?.attributes.get('Algorithm') !== SAML_DIGEST_METHOD_SHA256) {
    return unsupported('digest_method');
  }
  const digest = onlyChild(elements, 'DigestValue', reference);
  return digest === null ? unsupported('digest_value') : textOf(xml, digest);
}

function countId(elements: readonly StrictXmlElement[], id: string): number {
  return elements.reduce(
    (count, element) =>
      count + SAML_ID_ATTRIBUTES.filter((name) => element.attributes.get(name) === id).length,
    0,
  );
}

function isInside(element: StrictXmlElement, ancestor: StrictXmlElement): boolean {
  let current = element.parent;
  while (current !== null) {
    if (current === ancestor) return true;
    current = current.parent;
  }
  return false;
}

/**
 * The one NameID: `Assertion > Subject > NameID`, plain text. An entity is
 * refused rather than returned undecoded as somebody's identity.
 */
function readNameId(
  xml: string,
  elements: readonly StrictXmlElement[],
  assertion: StrictXmlElement,
): string | null {
  const nameId = only(elements, 'NameID');
  if (nameId?.parent?.localName !== 'Subject' || nameId.parent.parent !== assertion) return null;
  if (nameId.children.length > 0) return null;
  const text = textOf(xml, nameId);
  return text === '' || text.includes('&') ? null : text;
}

function childrenNamed(element: StrictXmlElement, localName: string): StrictXmlElement[] {
  return element.children.filter((child) => child.localName === localName);
}

function readAttributeStatements(xml: string, assertion: StrictXmlElement): SamlAttribute[] {
  return childrenNamed(assertion, 'AttributeStatement')
    .flatMap((statement) => childrenNamed(statement, 'Attribute'))
    .flatMap((attribute) => {
      const name = attribute.attributes.get('Name');
      if (name === undefined || name === '') return [];
      const values = childrenNamed(attribute, 'AttributeValue').map((value) => textOf(xml, value));
      return [{ name, values }];
    });
}
