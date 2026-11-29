/**
 * An element the SAML extractor looks for: the exact text its opening tag starts
 * with and its closing tags, one for each spelling of the namespace prefix.
 */
export type SamlElement = {
  readonly openers: readonly string[];
  readonly closers: readonly string[];
};

/** Where an element sits in the XML: the whole element, and the text between its tags. */
export type SamlElementMatch = {
  start: number;
  end: number;
  innerStart: number;
  innerEnd: number;
};

/** Where an opening tag's name ends. */
export type SamlOpening = {
  start: number;
  nameEnd: number;
};

/**
 * What one pass over the XML records so the attribute scan never has to look for
 * something that is not there: every place `Name="` is written, the last place a
 * quote and a `>` are, and the last `>` before the last closing tag (a tag that
 * is to be closed has to end before that closing tag starts).
 */
export type SamlAttributeIndex = {
  namePositions: number[];
  lastQuote: number;
  lastTagEnd: number;
  lastTagEndBeforeClosing: number;
};

/**
 * An `Attribute` element: its `Name`, the text between its tags and the index
 * just after its closing tag.
 */
export type SamlAttributeBlock = {
  name: string;
  inner: string;
  end: number;
};

export type SamlAttribute = {
  name: string;
  values: string[];
};

export type ParsedSamlResponse = {
  xml: string;
  issuer: string | null;
  nameId: string | null;
  x509: string | null;
  signedInfo: string | null;
  signatureValue: string | null;
  attributes: SamlAttribute[];
};

export type SamlVerificationResult =
  | {
      ok: true;
      nameId: string;
      attributes: SamlAttribute[];
    }
  | { ok: false; reason: string };

export type OrgSsoMetadata = {
  expectedIssuer: string;
  acceptedFingerprintsSha256?: string[];
};

/** One element as the strict reader found it, with where its bytes are. */
export type StrictXmlElement = {
  readonly name: string;
  readonly localName: string;
  readonly attributes: ReadonlyMap<string, string>;
  readonly parent: StrictXmlElement | null;
  readonly children: StrictXmlElement[];
  readonly start: number;
  readonly openEnd: number;
  closeStart: number;
  end: number;
};

/** Where the strict reader is: the elements read so far and the open ones. */
export type StrictXmlState = {
  readonly elements: StrictXmlElement[];
  readonly open: StrictXmlElement[];
};

/**
 * The one signed assertion of a response. `signedXml` is the assertion with its
 * signature cut out; `issuer`, `nameId` and `attributes` are read from inside it
 * only, and mean nothing until the signature and the digest have been checked.
 */
export type SamlSignedAssertion = {
  signedXml: string;
  signedInfoXml: string;
  signatureValue: string;
  certificate: string;
  digestValue: string;
  issuer: string;
  nameId: string;
  attributes: SamlAttribute[];
};

export type SamlRefusal = { ok: false; reason: string };

export type SamlAssertionReading = { ok: true; assertion: SamlSignedAssertion } | SamlRefusal;

/** The parts of the one `Signature` of a response. */
export type SamlSignatureParts = {
  signature: StrictXmlElement;
  signedInfo: StrictXmlElement;
  signatureValue: string;
  certificate: string;
  digestValue: string;
};
