/** A passage a draft puts in quotation marks, and the sources cited on its line. */
export type QuotedCitation = { quote: string; urls: string[] };

/** One answer of research-service's citation check, with the quote it was asked about. */
export type QuoteCheck = { quote: string; url: string; status: string };
