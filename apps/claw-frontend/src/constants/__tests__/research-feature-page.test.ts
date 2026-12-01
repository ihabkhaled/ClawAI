import { describe, expect, it } from 'vitest';

import { FEATURES_CLUSTER_CONTENT_BY_LOCALE } from '@/constants/features-cluster-content.constants';
import {
  FEATURES_FLAGSHIP_REVIEW_DATE,
  FEATURES_RESEARCH_REVIEW_DATE,
  getFeatureCapabilityPath,
  getFeatureCapabilityReviewDate,
  getFeatureCapabilitySlug,
} from '@/constants/features-cluster.constants';
import { LEARN_RELATED_PATHS } from '@/constants/learn.constants';
import { USE_CASES_RELATED_PATHS } from '@/constants/use-cases-cluster.constants';
import { FeatureCapability } from '@/enums/feature-capability.enum';
import { LearnTopic } from '@/enums/learn-topic.enum';
import { Locale } from '@/enums/locale.enum';
import { UseCaseTask } from '@/enums/use-case-task.enum';
import { getPageBySlugAndLocale } from '@/utilities/content-registry.utility';

/**
 * The research engine's public page (rule 66) is the research capability page. It was updated, not duplicated, when
 * research began to plan from the whole chat (ADR-226), to open only proven addresses (ADR-239), and to check its
 * evidence in code (ADR-243), and to let a model ask for more within limits (ADR-244).
 */
const RESEARCH = FeatureCapability.NARRATED_RESEARCH;
const SECTION_IDS = [
  'a-planner-not-a-keyword',
  'it-searches-for-what-you-mean',
  'a-narrated-work-log',
  'tiered-and-polite-fetching',
  'only-links-with-proof',
  'research-in-rounds',
  'more-than-a-web-search',
  'evidence-you-can-trace',
  'how-sources-are-checked',
  'captions-and-further-links',
  'when-the-model-asks-for-more',
  'where-the-deeper-research-applies',
];
const FAQ_COUNT = 8;

describe('research engine public page', () => {
  it.each(Object.values(Locale))('%s: carries every section and question', (locale) => {
    const content = FEATURES_CLUSTER_CONTENT_BY_LOCALE[locale].capabilities[RESEARCH];
    expect(content.sections.map((section) => section.id)).toEqual(SECTION_IDS);
    expect(content.faq).toHaveLength(FAQ_COUNT);
    for (const section of content.sections) {
      for (const paragraph of section.paragraphs) {
        expect(paragraph.length, `${locale}/${section.id}`).toBeGreaterThan(30);
      }
    }
  });

  it('has its own review date, so the other flagship pages are not marked as re-checked', () => {
    expect(FEATURES_RESEARCH_REVIEW_DATE).toBe('2026-11-30');
    expect(getFeatureCapabilityReviewDate(RESEARCH)).toBe(FEATURES_RESEARCH_REVIEW_DATE);
    expect(getFeatureCapabilityReviewDate(FeatureCapability.READ_ALOUD)).toBe(
      FEATURES_FLAGSHIP_REVIEW_DATE,
    );
    expect(
      getPageBySlugAndLocale(getFeatureCapabilitySlug(RESEARCH), Locale.EN)?.lastReviewed,
    ).toBe(FEATURES_RESEARCH_REVIEW_DATE);
  });

  it('is linked from the research use case and the tool-calling explainer', () => {
    const path = getFeatureCapabilityPath(RESEARCH);
    expect(USE_CASES_RELATED_PATHS[UseCaseTask.RESEARCH_AND_FACT_FINDING]).toContain(path);
    expect(LEARN_RELATED_PATHS[LearnTopic.HOW_AI_TOOL_CALLING_WORKS]).toContain(path);
  });

  it('says in English that Compare and the labs run a simpler research pass', () => {
    const limits = FEATURES_CLUSTER_CONTENT_BY_LOCALE[Locale.EN].capabilities[
      RESEARCH
    ].sections.find((section) => section.id === 'where-the-deeper-research-applies');
    expect(limits?.paragraphs.join(' ')).toMatch(/Compare.+simpler research pass/u);
  });

  it('states the limits of the source checks beside the claim (ADR-243)', () => {
    const content = FEATURES_CLUSTER_CONTENT_BY_LOCALE[Locale.EN].capabilities[RESEARCH];
    const checks = content.sections
      .find((section) => section.id === 'how-sources-are-checked')
      ?.paragraphs.join(' ');
    expect(checks).toContain('not whether the statement is true');
    expect(checks).toContain('without a figure are not assessed');
    expect(checks).toContain('different languages are not compared');
    expect(checks).toContain('not shown on screen');
    expect(content.faq.some((entry) => entry.answer.startsWith('No. '))).toBe(true);
  });

  it('states when a model may not get more research, and where it does not apply (ADR-244)', () => {
    const asks = FEATURES_CLUSTER_CONTENT_BY_LOCALE[Locale.EN].capabilities[RESEARCH].sections
      .find((section) => section.id === 'when-the-model-asks-for-more')
      ?.paragraphs.join(' ');
    expect(asks).toContain('one more search');
    expect(asks).toContain('never runs with research off');
    expect(asks).toContain('local-only');
    expect(asks).toContain('within fixed limits');
    expect(asks).toContain('None of this covers the coding agent');
    expect(asks).toContain('Consensus combines the answers');
  });

  /**
   * Claim safety: none of this was shipped when the page was last reviewed. Remove a line only in the change that
   * ships the capability and re-reviews the page.
   */
  it('claims no speech-to-text and no guaranteed truth', () => {
    const content = FEATURES_CLUSTER_CONTENT_BY_LOCALE[Locale.EN].capabilities[RESEARCH];
    const prose = JSON.stringify(content).toLowerCase();
    expect(prose).not.toMatch(/transcri|speech[- ]to[- ]text/u);
    expect(prose).not.toMatch(/guaranteed (to be )?(correct|accurate|true)|we guarantee/u);
  });
});
