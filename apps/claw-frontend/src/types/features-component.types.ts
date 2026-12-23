import type { FeatureCapability } from '@/enums/feature-capability.enum';
import type { Locale } from '@/enums/locale.enum';
import type {
  FeatureCapabilityCard,
  FeatureCapabilitySiblingLink,
  FeatureRequestExamplesCopy,
} from '@/types/features-cluster.types';

export type FeatureCapabilityCardsProps = {
  cards: ReadonlyArray<FeatureCapabilityCard>;
};

export type FeatureCapabilityRailProps = {
  label: string;
  items: ReadonlyArray<FeatureCapabilitySiblingLink>;
};

export type FeaturePageTeaserProps = {
  locale: Locale;
  capability: FeatureCapability;
};

export type FeatureCapabilityPageProps = {
  capability: FeatureCapability;
};

export type FeatureRequestExamplesProps = {
  copy: FeatureRequestExamplesCopy;
};
