import {
  HighlightAspect,
  HighlightCategory,
  HighlightCategoryPack,
  HighlightClipFraming,
  HighlightClipStatus,
  HighlightErrorCode,
  HighlightJobStatus,
  HighlightModerationFlag,
  HighlightPublicationStatus,
  HighlightRenditionAspect,
  HighlightStage,
  HighlightStageStatus,
  HighlightTiktokPostStatus,
  HighlightTiktokPrivacy,
  HighlightVisibility,
  HighlightYoutubeAccountStatus,
  Permission as SharedPermission,
  ProductFeature,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { HIGHLIGHT_ERROR_MESSAGES } from '@/constants/highlight-error.constants';
import { PRIVATE_ROUTE_PREFIXES } from '@/constants/private-route-prefixes.constants';
import { ROUTES } from '@/constants/routes.constants';
import { SIDEBAR_NAV_ITEMS } from '@/constants/sidebar.constants';
import { FeatureAccessStatus } from '@/enums/feature-access-status.enum';
import { HighlightEnumSection, HighlightPublishBlocker } from '@/enums/highlight.enum';
import { Locale } from '@/enums/locale.enum';
import { Permission } from '@/enums/permission.enum';
import { getDictionary, getTranslation } from '@/lib/i18n/translations';
import { toFeatureAccessView } from '@/utilities/feature-access.utility';
import {
  highlightBlockerKey,
  highlightEnumKey,
  highlightErrorMessageKey,
} from '@/utilities/highlight-format.utility';
import { requiredPermissionForPath } from '@/utilities/route-permission.utility';
import { applyFeatureAccess, filterSidebarItems } from '@/utilities/sidebar-visibility.utility';

const SECTION_VALUES: Record<HighlightEnumSection, string[]> = {
  [HighlightEnumSection.CATEGORIES]: Object.values(HighlightCategory),
  [HighlightEnumSection.PACKS]: Object.values(HighlightCategoryPack),
  [HighlightEnumSection.ASPECTS]: [
    ...Object.values(HighlightAspect),
    ...Object.values(HighlightRenditionAspect),
  ],
  [HighlightEnumSection.FRAMINGS]: Object.values(HighlightClipFraming),
  [HighlightEnumSection.VISIBILITY]: Object.values(HighlightVisibility),
  [HighlightEnumSection.STAGES]: Object.values(HighlightStage),
  [HighlightEnumSection.STAGE_STATUS]: Object.values(HighlightStageStatus),
  [HighlightEnumSection.JOB_STATUS]: Object.values(HighlightJobStatus),
  [HighlightEnumSection.CLIP_STATUS]: Object.values(HighlightClipStatus),
  [HighlightEnumSection.PUBLICATION_STATUS]: Object.values(HighlightPublicationStatus),
  [HighlightEnumSection.ACCOUNT_STATUS]: Object.values(HighlightYoutubeAccountStatus),
  [HighlightEnumSection.FLAGS]: Object.values(HighlightModerationFlag),
  [HighlightEnumSection.TIKTOK_PRIVACY]: Object.values(HighlightTiktokPrivacy),
  [HighlightEnumSection.TIKTOK_STATUS]: Object.values(HighlightTiktokPostStatus),
};

function flatten(value: unknown, prefix: string, out: Record<string, string>) {
  if (typeof value === 'string') {
    out[prefix] = value;
    return out;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    flatten(child, prefix === '' ? key : `${prefix}.${key}`, out);
  }
  return out;
}

describe('Highlight Studio registration', () => {
  it('mirrors the two permissions exactly', () => {
    expect<string>(Permission.HIGHLIGHTS_USE).toBe(SharedPermission.HIGHLIGHTS_USE);
    expect<string>(Permission.ADMIN_HIGHLIGHTS_MANAGE).toBe(
      SharedPermission.ADMIN_HIGHLIGHTS_MANAGE,
    );
  });

  it('leaves the user pages open so content already made stays manageable (ADR-242)', () => {
    for (const path of [
      ROUTES.HIGHLIGHTS,
      ROUTES.HIGHLIGHT_NEW,
      ROUTES.HIGHLIGHT_JOB('abc'),
      '/highlights/youtube/callback',
      '/highlights/tiktok/callback',
    ]) {
      expect(requiredPermissionForPath(path)).toBeNull();
    }
    expect(requiredPermissionForPath(ROUTES.ADMIN_HIGHLIGHTS)).toBe(
      Permission.ADMIN_HIGHLIGHTS_MANAGE,
    );
  });

  it('keeps the pages out of search engines', () => {
    expect(PRIVATE_ROUTE_PREFIXES).toContain(ROUTES.HIGHLIGHTS);
  });

  it('shows the user entry only while the access hook lists it', () => {
    const hrefs = (status: FeatureAccessStatus): string[] =>
      applyFeatureAccess(
        filterSidebarItems(
          SIDEBAR_NAV_ITEMS,
          () => true,
          () => true,
        ),
        {
          [ProductFeature.HIGHLIGHTS]: toFeatureAccessView(ProductFeature.HIGHLIGHTS, {
            status,
            reason: null,
          }),
        },
      ).map((item) => item.href);
    expect(hrefs(FeatureAccessStatus.ALLOWED)).toContain(ROUTES.HIGHLIGHTS);
    expect(hrefs(FeatureAccessStatus.LOCKED)).toContain(ROUTES.HIGHLIGHTS);
    expect(hrefs(FeatureAccessStatus.HIDDEN)).not.toContain(ROUTES.HIGHLIGHTS);
    expect(hrefs(FeatureAccessStatus.LOADING)).not.toContain(ROUTES.HIGHLIGHTS);
  });

  it('keeps the admin entry while the feature is off, so it can be switched on', () => {
    const admin = applyFeatureAccess(SIDEBAR_NAV_ITEMS, {}).find(
      (item) => item.href === ROUTES.ADMIN,
    );
    expect(admin?.children?.map((item) => item.href)).toContain(ROUTES.ADMIN_HIGHLIGHTS);
  });
});

describe('Highlight Studio translations', () => {
  const english = flatten(getDictionary(Locale.EN).highlights, '', {});
  it.each(Object.values(Locale))('%s labels every wire enum value and error code', (locale) => {
    const keys = [
      ...Object.entries(SECTION_VALUES).flatMap(([section, values]) =>
        values.map((value) => highlightEnumKey(section as HighlightEnumSection, value)),
      ),
      ...Object.values(HighlightErrorCode).map((code) => highlightErrorMessageKey(code)),
      ...Object.values(HighlightPublishBlocker).map((blocker) => highlightBlockerKey(blocker)),
      highlightErrorMessageKey(null),
      highlightErrorMessageKey('SOMETHING_NEW'),
    ];
    expect(keys.filter((key) => getTranslation(locale, key) === key)).toEqual([]);
  });

  it('maps every stable error code', () => {
    expect(Object.keys(HIGHLIGHT_ERROR_MESSAGES).toSorted()).toEqual(
      Object.values(HighlightErrorCode).toSorted(),
    );
  });

  it.each(Object.values(Locale).filter((locale) => locale !== Locale.EN))(
    '%s translates the sentences rather than repeating English',
    (locale) => {
      const localized = flatten(getDictionary(locale).highlights, '', {});
      // A single word can be the same in two languages; a sentence cannot.
      const repeated = Object.entries(english)
        .filter(([key, value]) => value.includes(' ') && localized[key] === value)
        .map(([key]) => key);
      expect(repeated).toEqual([]);
    },
  );
});
