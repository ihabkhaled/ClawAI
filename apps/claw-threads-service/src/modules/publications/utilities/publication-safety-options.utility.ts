import { evaluatePublicationSafety } from './publication-safety.utility';
import {
  findSensitiveSpans,
  hashSensitiveValue,
  redactSensitive,
} from './publication-sensitive-spans.utility';

/** What the owner can do about a block: hide the flagged values, or consent to publish them. */
export function safetyResolutionOptions(
  markdown: string,
  urls: readonly string[],
  consented: ReadonlySet<string>,
): { canRedact: boolean; canConsent: boolean } {
  const spans = findSensitiveSpans(markdown);
  const redacted = redactSensitive(
    markdown,
    spans.filter((span) => !(span.consentable && consented.has(hashSensitiveValue(span.value)))),
  );
  const everyValue = new Set([
    ...consented,
    ...spans.filter((span) => span.consentable).map((span) => hashSensitiveValue(span.value)),
  ]);
  return {
    canRedact: evaluatePublicationSafety(redacted, urls, consented).approved,
    canConsent: evaluatePublicationSafety(markdown, urls, everyValue).approved,
  };
}
