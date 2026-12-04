import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { FeaturePageTeaser } from '@/components/marketing/features/feature-page-teaser';
import { MarketingSceneGallery } from '@/components/marketing/shared/marketing-scene-gallery';
import { FEATURES_CLUSTER_CONTENT_BY_LOCALE } from '@/constants/features-cluster-content.constants';
import {
  FEATURES_LINKS_REVIEW_DATE,
  FEATURES_RELATED_PATHS,
  getFeatureCapabilityPath,
  getFeatureCapabilityReviewDate,
} from '@/constants/features-cluster.constants';
import { MARKETING_SCENES_CONTENT_BY_LOCALE } from '@/constants/marketing-scenes-content.constants';
import {
  FEATURE_CAPABILITY_SCENES,
  MARKETING_SCENES,
} from '@/constants/marketing-scenes.constants';
import { FeatureCapability } from '@/enums/feature-capability.enum';
import { Locale } from '@/enums/locale.enum';

/**
 * The public page for links in chat (rule 66, ADR-271). Every claim is bounded by the ADR: public content only,
 * a platform may block, watching costs what an uploaded video costs, one picture per post.
 */
const LINKS = FeatureCapability.LINKS_IN_CHAT;
const SECTION_IDS = [
  'what-gets-read',
  'watched-only-when-needed',
  'posts-and-pictures',
  'public-content-only',
  'cost-and-limits',
  'safety-and-where-it-works',
];

function content(locale: Locale) {
  return FEATURES_CLUSTER_CONTENT_BY_LOCALE[locale].capabilities[LINKS];
}

describe('links in chat public page', () => {
  it.each(Object.values(Locale))('%s: carries every section and question', (locale) => {
    expect(content(locale).sections.map((section) => section.id)).toEqual(SECTION_IDS);
    expect(content(locale).faq).toHaveLength(5);
  });

  it.each(Object.values(Locale))('%s: states the numeric limits of ADR-271', (locale) => {
    const limits = content(locale)
      .sections.find((section) => section.id === 'cost-and-limits')
      ?.paragraphs.join(' ');
    expect(limits).toContain('480p');
    expect(limits).toContain('50');
    expect(limits).toContain('30');
  });

  it('states the limits beside the claims, in English', () => {
    const prose = JSON.stringify(content(Locale.EN));
    expect(prose).toContain('upload the file');
    expect(prose).toContain('cookies');
    expect(prose).toContain('Only one picture');
    expect(prose).toContain('several videos is not downloaded');
    expect(prose).toContain('photo posts on X give their text only');
    expect(prose).toContain('not every link will work');
    expect(prose).toContain('not in the coding agent');
    expect(prose).not.toMatch(
      /(works with|supports|reads) (every|all|any) (platform|site|link)|guarantee/iu,
    );
  });

  it('has its own review date and is linked from the multimodal and research pages', () => {
    expect(getFeatureCapabilityReviewDate(LINKS)).toBe(FEATURES_LINKS_REVIEW_DATE);
    const path = getFeatureCapabilityPath(LINKS);
    expect(FEATURES_RELATED_PATHS[FeatureCapability.MULTIMODAL_AI]).toContain(path);
    expect(FEATURES_RELATED_PATHS[FeatureCapability.NARRATED_RESEARCH]).toContain(path);
  });

  it('no longer says on the research page that ClawAI never asks YouTube for captions', () => {
    const research = FEATURES_CLUSTER_CONTENT_BY_LOCALE[Locale.EN].capabilities[
      FeatureCapability.NARRATED_RESEARCH
    ].sections.find((section) => section.id === 'captions-and-further-links');
    expect(research?.paragraphs.join(' ')).not.toContain('never asks YouTube');
    expect(research?.paragraphs.join(' ')).toContain('handled separately');
  });

  it('shows the real screenshots of the feature, never the failed-link one', () => {
    const sources = FEATURE_CAPABILITY_SCENES[LINKS].map((id) => MARKETING_SCENES[id].src);
    expect(sources).toEqual([
      '/marketing/links-in-chat/watched-video-answer.webp',
      '/marketing/links-in-chat/captions-only-answer.webp',
    ]);
  });

  it.each(Object.values(Locale))('%s: draws both screenshots with their alt text', (locale) => {
    const { unmount } = render(
      <MarketingSceneGallery locale={locale} scenes={FEATURE_CAPABILITY_SCENES[LINKS]} />,
    );
    const images = screen.getAllByRole('img');
    expect(images).toHaveLength(2);
    for (const [index, id] of FEATURE_CAPABILITY_SCENES[LINKS].entries()) {
      const copy = MARKETING_SCENES_CONTENT_BY_LOCALE[locale].scenes[id];
      expect(images[index]?.getAttribute('alt')).toBe(copy.alt);
    }
    unmount();
  });

  it.each(Object.values(Locale))('%s: the teaser links to the page in that language', (locale) => {
    const { unmount } = render(<FeaturePageTeaser locale={locale} capability={LINKS} />);
    const link = screen.getByRole('link', { name: content(locale).title });
    expect(link.getAttribute('href')).toContain(getFeatureCapabilityPath(LINKS));
    expect(screen.getByText(content(locale).summary)).toBeDefined();
    unmount();
  });
});
