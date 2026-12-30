import { filterPromptInjection } from '../../../common/utilities/content-safety.utility';
import {
  ACADEMIC_HOST_PATTERN,
  CREDIBILITY_HIGH_MIN_SCORE,
  CREDIBILITY_MEDIUM_MIN_SCORE,
  OFFICIAL_HOST_PATTERN,
  PLATFORM_CATEGORY_SOURCE_CLASS,
  SOURCE_CLASS_BASE_SCORES,
  SOURCE_CLASS_HOSTS,
  SOURCE_SCORE_ADJUSTMENTS,
} from '../constants/source-score.constants';
import { CredibilityLevel } from '../enums/credibility-level.enum';
import { CredibilityReason } from '../enums/credibility-reason.enum';
import { SourceClass } from '../enums/source-class.enum';
import type { SourceCredibility, ValidationItem } from '../types/validation.types';

/** The host of a URL, lower-case and without `www.`; empty when unreadable. */
export function sourceHostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./u, '');
  } catch {
    return '';
  }
}

/** The registry's category (admin data) wins; then well-known hosts, then host suffixes. */
export function sourceClassOf(item: Pick<ValidationItem, 'url' | 'platformCategory'>): SourceClass {
  const tagged = PLATFORM_CATEGORY_SOURCE_CLASS.get(item.platformCategory ?? '');
  if (tagged !== undefined) {
    return tagged;
  }
  const host = sourceHostOf(item.url);
  const known = SOURCE_CLASS_HOSTS.find(([, hosts]) =>
    hosts.some((entry) => host === entry || host.endsWith(`.${entry}`)),
  );
  if (known !== undefined) {
    return known[0];
  }
  if (OFFICIAL_HOST_PATTERN.test(host)) {
    return SourceClass.OFFICIAL;
  }
  return ACADEMIC_HOST_PATTERN.test(host) ? SourceClass.ACADEMIC : SourceClass.WEB;
}

/** A score with the reasons that built it (never a bare number). */
export function scoreSource(item: ValidationItem, isCopy: boolean): SourceCredibility {
  const sourceClass = sourceClassOf(item);
  const reasons = reasonsOf(item, isCopy);
  const total = reasons.reduce(
    (sum, reason) => sum + (SOURCE_SCORE_ADJUSTMENTS.get(reason) ?? 0),
    baseScoreOf(sourceClass),
  );
  const score = Math.round(Math.min(1, Math.max(0, total)) * 100) / 100;
  return { sourceClass, score, level: levelOf(score), reasons };
}

export function baseScoreOf(sourceClass: SourceClass): number {
  return SOURCE_CLASS_BASE_SCORES.get(sourceClass) ?? 0;
}

export function levelOf(score: number): CredibilityLevel {
  if (score >= CREDIBILITY_HIGH_MIN_SCORE) {
    return CredibilityLevel.HIGH;
  }
  return score >= CREDIBILITY_MEDIUM_MIN_SCORE ? CredibilityLevel.MEDIUM : CredibilityLevel.LOW;
}

function reasonsOf(item: ValidationItem, isCopy: boolean): CredibilityReason[] {
  const checks: Array<[boolean, CredibilityReason]> = [
    [item.source !== 'search' && item.thin !== true, CredibilityReason.PAGE_READ],
    [item.source === 'search', CredibilityReason.SNIPPET_ONLY],
    [item.thin === true, CredibilityReason.PAGE_NOT_READABLE],
    [item.publishedAt !== null, CredibilityReason.DATED],
    [isCopy, CredibilityReason.COPY_OF_ANOTHER_SOURCE],
    [
      item.instructionsWithheld === true || filterPromptInjection(item.snippet).detected.length > 0,
      CredibilityReason.INSTRUCTIONS_IN_PAGE,
    ],
  ];
  return [
    CredibilityReason.PUBLISHER_CLASS,
    ...checks.flatMap(([applies, reason]) => (applies ? [reason] : [])),
  ];
}
