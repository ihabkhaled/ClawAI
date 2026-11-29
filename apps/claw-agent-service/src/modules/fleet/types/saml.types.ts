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
