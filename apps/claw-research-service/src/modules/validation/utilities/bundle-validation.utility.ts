import { validateEvidence } from './validate-evidence.utility';
import { validationNotesOf } from './validation-notes.utility';
import type { EvidenceBundle, EvidenceItem } from '../../research/types/evidence-bundle.types';
import type { EvidenceValidation, ModelClaimPair, ValidationItem } from '../types/validation.types';

/**
 * The bundle with its validation (plan B5), all additive: each item gets its
 * credibility (and, for a copy, `syndicationOf`), copies move behind the sources
 * they repeat (every item is kept, order otherwise unchanged), the warnings gain
 * the notes the answering model must honour, `stats` gains the counts, and
 * `validation` carries the claim graph. Quotes are read from the DELIVERED
 * snippets, so every quote is in the text the model gets.
 */
export function withValidation(
  bundle: EvidenceBundle,
  queries: readonly string[],
  modelPairs: readonly ModelClaimPair[] = [],
): EvidenceBundle {
  const validation = validateEvidence({
    items: bundle.items.map(toValidationItem),
    topic: [bundle.intent, ...queries].join('\n'),
    modelPairs,
  });
  if (validation === null) {
    return bundle;
  }
  const items = annotatedItems(bundle.items, validation);
  return {
    ...bundle,
    items: [
      ...items.filter((item) => item.syndicationOf === undefined),
      ...items.filter((item) => item.syndicationOf !== undefined),
    ],
    warnings: [...bundle.warnings, ...validationNotesOf(validation)],
    ...(bundle.stats === undefined ? {} : { stats: { ...bundle.stats, ...countsOf(validation) } }),
    validation,
  };
}

export function toValidationItem(item: EvidenceItem): ValidationItem {
  return {
    id: item.id,
    url: item.url,
    snippet: item.snippet,
    source: item.source,
    publishedAt: item.publishedAt,
    ...(item.platformCategory === undefined ? {} : { platformCategory: item.platformCategory }),
    ...(item.fetch?.thin === true ? { thin: true } : {}),
    ...(item.media === undefined ? {} : { segments: item.media.segments }),
  };
}

function annotatedItems(
  items: readonly EvidenceItem[],
  validation: EvidenceValidation,
): EvidenceItem[] {
  const byId = new Map(validation.sources.map((source) => [source.itemId, source]));
  return items.map((item) => {
    const source = byId.get(item.id);
    if (source === undefined) {
      return item;
    }
    return {
      ...item,
      credibility: { sourceClass: source.sourceClass, level: source.level },
      ...(source.copyOf === null ? {} : { syndicationOf: source.copyOf }),
    };
  });
}

function countsOf(validation: EvidenceValidation): {
  independentSources: number;
  syndicatedCopies: number;
  claimsEvaluated: number;
  disagreements: number;
} {
  return {
    independentSources: validation.independentSources,
    syndicatedCopies: validation.syndicatedCopies,
    claimsEvaluated: validation.claims.length,
    disagreements: validation.disagreements.length,
  };
}
