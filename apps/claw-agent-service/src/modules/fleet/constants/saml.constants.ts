import type { SamlElement } from '../types/saml.types';

/**
 * The elements the SAML extractor (`saml-xml-scan.utility.ts`) looks for. A tag
 * may carry no namespace prefix or the usual one for its schema (`saml:` or
 * `saml2:` for assertion elements, `ds:` for signature elements), so each lists
 * the exact text an opening tag starts with and a closing tag is.
 *
 * The extractor replaced seven regular expressions of the form `<prefix?Name
 * [^>]*>…</prefix?Name>`. Their spelling rules are kept as they were: a name may
 * be followed by more name characters before the tag's `>` (`<IssuerX>` opens an
 * Issuer), and a closing tag does not have to use the opening tag's prefix.
 */
export const SAML_ISSUER_ELEMENT: SamlElement = {
  openers: ['<saml:Issuer', '<saml2:Issuer', '<Issuer'],
  closers: ['</saml:Issuer>', '</saml2:Issuer>', '</Issuer>'],
};

export const SAML_NAME_ID_ELEMENT: SamlElement = {
  openers: ['<saml:NameID', '<saml2:NameID', '<NameID'],
  closers: ['</saml:NameID>', '</saml2:NameID>', '</NameID>'],
};

export const SAML_X509_CERTIFICATE_ELEMENT: SamlElement = {
  openers: ['<ds:X509Certificate', '<X509Certificate'],
  closers: ['</ds:X509Certificate>', '</X509Certificate>'],
};

export const SAML_SIGNED_INFO_ELEMENT: SamlElement = {
  openers: ['<ds:SignedInfo', '<SignedInfo'],
  closers: ['</ds:SignedInfo>', '</SignedInfo>'],
};

export const SAML_SIGNATURE_VALUE_ELEMENT: SamlElement = {
  openers: ['<ds:SignatureValue', '<SignatureValue'],
  closers: ['</ds:SignatureValue>', '</SignatureValue>'],
};

export const SAML_ATTRIBUTE_ELEMENT: SamlElement = {
  openers: ['<saml:Attribute', '<saml2:Attribute', '<Attribute'],
  closers: ['</saml:Attribute>', '</saml2:Attribute>', '</Attribute>'],
};

export const SAML_ATTRIBUTE_VALUE_ELEMENT: SamlElement = {
  openers: ['<saml:AttributeValue', '<saml2:AttributeValue', '<AttributeValue'],
  closers: ['</saml:AttributeValue>', '</saml2:AttributeValue>', '</AttributeValue>'],
};

/** Characters the scan looks for. */
export const SAML_TAG_START = '<';
export const SAML_TAG_END = '>';
export const SAML_CLOSING_TAG_START = '</';
export const SAML_QUOTE = '"';

/** What an attribute's name is written after, inside its opening tag. */
export const SAML_ATTRIBUTE_NAME_MARKER = 'Name="';

/** A certificate fingerprint as it is stored and compared: SHA-256, 64 hex characters. */
export const SAML_FINGERPRINT_PATTERN = /^[0-9a-f]{64}$/;

/** The longest spelling of a fingerprint the metadata route reads (95 with colons). */
export const SAML_FINGERPRINT_INPUT_MAX_LENGTH = 200;

/**
 * The strict reader's grammar. Both are sticky (tried at one position only) and
 * their neighbouring character classes never overlap, so they read in linear time.
 */
// eslint-disable-next-line security/detect-unsafe-regex -- sticky; the optional part starts with ":", which the part before cannot match
export const SAML_XML_NAME_PATTERN = /[A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?/y;
export const SAML_XML_ATTRIBUTE_PATTERN =
  // eslint-disable-next-line security/detect-unsafe-regex -- sticky; neighbouring character classes never overlap
  /\s+([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)="([^"<>]*)"/y;
export const SAML_XML_DECLARATION_START = '<?xml ';
export const SAML_XML_DECLARATION_END = '?>';

/** A real response has a few dozen elements, a few deep. */
export const SAML_XML_MAX_ELEMENTS = 5000;
export const SAML_XML_MAX_DEPTH = 32;

/** The attributes an XML signature reference can resolve to. */
export const SAML_ID_ATTRIBUTES: readonly string[] = ['ID', 'Id', 'id', 'xml:id'];

export const SAML_SIGNATURE_METHOD_RSA_SHA256 = 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256';
export const SAML_DIGEST_METHOD_SHA256 = 'http://www.w3.org/2001/04/xmlenc#sha256';
export const SAML_ALLOWED_TRANSFORMS: readonly string[] = [
  'http://www.w3.org/2000/09/xmldsig#enveloped-signature',
  'http://www.w3.org/2001/10/xml-exc-c14n#',
];
