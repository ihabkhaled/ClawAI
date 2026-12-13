import type { HighlightModelApiStyle } from '@claw/shared-types';

import type { ModelPickerGroup } from '@/types/component.types';
import type { TranslateFunction } from '@/types/i18n.types';

/** One entry of a platform-paid model chain (Live and Highlight Studio policies). */
export type PlatformModelRef = {
  connector: string;
  model: string;
  style: HighlightModelApiStyle;
};

/** The chat picker's catalogue, cut down to what the platform-paid clients can call. */
export type PlatformModelCatalog = {
  /** For a chain that sends text only. */
  text: ModelPickerGroup[];
  /** For a chain that sends frames: image-capable models only. */
  vision: ModelPickerGroup[];
  /** For a speech chain: models that hear audio, on a connector file-service can send audio to. */
  speech: ModelPickerGroup[];
  isLoading: boolean;
  /** False while loading or when no callable connector is listed: nothing is "unavailable" then. */
  isKnown: boolean;
};

/** The picker value of one saved entry, and whether the catalogue still offers it. */
export type PlatformModelChainRowView = { value: string; isUnavailable: boolean };

export type PlatformModelChainView = {
  groups: ModelPickerGroup[];
  rows: PlatformModelChainRowView[];
};

export type PlatformModelUnavailableLabels = { group: string; tag: string };

export type PlatformModelPickerFieldProps = {
  id: string;
  groups: ModelPickerGroup[];
  row: PlatformModelChainRowView;
  isLoading: boolean;
  ariaLabel: string;
  disabled?: boolean;
  onChange: (value: string | null) => void;
  t: TranslateFunction;
};
