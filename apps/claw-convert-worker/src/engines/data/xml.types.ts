import type { XmlTag } from './utilities/xml-tokens.utility';

/** The namespace of each prefix in force at a place. */
export type Scope = ReadonlyMap<string, string>;

export type XmlToken = { kind: 'text'; text: string } | { kind: 'open' | 'close'; tag: XmlTag };
