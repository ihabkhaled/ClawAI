import {
  HighlightCategory,
  HighlightCategoryPack,
  type HighlightCategoryPackView,
} from '@claw/shared-types';

/** Which categories each pack offers. CORE is always on; a job uses at most two more packs. */
export const HIGHLIGHT_CATEGORY_PACKS: readonly HighlightCategoryPackView[] = [
  {
    pack: HighlightCategoryPack.CORE,
    categories: [
      HighlightCategory.VIRAL_POTENTIAL,
      HighlightCategory.BEST_SCENE,
      HighlightCategory.HILARIOUS,
      HighlightCategory.FUNNY,
      HighlightCategory.COOL,
      HighlightCategory.EMOTIONAL,
      HighlightCategory.INFORMATIVE,
      HighlightCategory.SURPRISING,
    ],
  },
  {
    pack: HighlightCategoryPack.GAMING,
    categories: [
      HighlightCategory.BEST_KILL,
      HighlightCategory.BEST_PLAY,
      HighlightCategory.CLUTCH,
      HighlightCategory.SWEATY,
      HighlightCategory.THUG_LIFE,
      HighlightCategory.FAIL,
      HighlightCategory.RAGE_REACTION,
    ],
  },
  {
    pack: HighlightCategoryPack.SPORT,
    categories: [
      HighlightCategory.SCORING_PLAY,
      HighlightCategory.SKILL,
      HighlightCategory.DRAMA,
      HighlightCategory.CELEBRATION,
    ],
  },
  {
    pack: HighlightCategoryPack.NEWS,
    categories: [
      HighlightCategory.KEY_DEVELOPMENT,
      HighlightCategory.DIRECT_QUOTE,
      HighlightCategory.EVIDENCE_SHOWN,
      HighlightCategory.CONFRONTATION,
      HighlightCategory.CONTEXT_EXPLAINED,
    ],
  },
  {
    pack: HighlightCategoryPack.TECH,
    categories: [
      HighlightCategory.REVEAL,
      HighlightCategory.LIVE_DEMO,
      HighlightCategory.VERDICT,
      HighlightCategory.PRACTICAL_TIP,
      HighlightCategory.COMPARISON,
    ],
  },
  {
    pack: HighlightCategoryPack.TALK,
    categories: [
      HighlightCategory.HOT_TAKE,
      HighlightCategory.STORY,
      HighlightCategory.DEBATE_CLASH,
      HighlightCategory.QUOTABLE,
      HighlightCategory.EXPERT_INSIGHT,
    ],
  },
  {
    pack: HighlightCategoryPack.PERFORMANCE,
    categories: [HighlightCategory.PEAK_PERFORMANCE, HighlightCategory.CROWD_MOMENT],
  },
];
