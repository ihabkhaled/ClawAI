import { HfCategoryChoice, HfQualityTierChoice, HfSearchSort } from '@/enums/hf-search.enum';

export const HF_SEARCH_DEBOUNCE_MS = 350;
export const HF_SEARCH_RESULT_LIMIT = 30;
export const HF_DEFAULT_QUANTIZATION = 'Q4_K_M';

export const HF_SORT_OPTIONS: ReadonlyArray<{ value: HfSearchSort; labelKey: string }> = [
  { value: HfSearchSort.TRENDING, labelKey: 'codeLabels.huggingFace.sortTrending' },
  { value: HfSearchSort.DOWNLOADS, labelKey: 'codeLabels.huggingFace.sortDownloads' },
  { value: HfSearchSort.LIKES, labelKey: 'codeLabels.huggingFace.sortLikes' },
  { value: HfSearchSort.LAST_MODIFIED, labelKey: 'codeLabels.huggingFace.sortUpdated' },
];

export const HF_CATEGORY_OPTIONS: ReadonlyArray<{ value: HfCategoryChoice; labelKey: string }> = [
  { value: HfCategoryChoice.GENERAL, labelKey: 'localFrontier.filters.categoryGeneral' },
  { value: HfCategoryChoice.CODING, labelKey: 'localFrontier.filters.categoryCoding' },
  { value: HfCategoryChoice.REASONING, labelKey: 'localFrontier.filters.categoryReasoning' },
  { value: HfCategoryChoice.THINKING, labelKey: 'localFrontier.filters.categoryThinking' },
  { value: HfCategoryChoice.FILE_GENERATION, labelKey: 'localFrontier.filters.categoryFileGen' },
];

export const HF_QUALITY_TIER_OPTIONS: ReadonlyArray<{
  value: HfQualityTierChoice;
  labelKey: string;
}> = [
  { value: HfQualityTierChoice.SURVIVAL, labelKey: 'localFrontier.qualityTier.survival' },
  { value: HfQualityTierChoice.BALANCED, labelKey: 'localFrontier.qualityTier.balanced' },
  { value: HfQualityTierChoice.BEST, labelKey: 'localFrontier.qualityTier.best' },
];
