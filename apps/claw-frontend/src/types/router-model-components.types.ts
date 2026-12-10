import type { ReactElement } from 'react';

import type { RouterModelRowDisplay } from './use-router-models-page.types';

export type RouterModelRowProps = {
  row: RouterModelRowDisplay;
  onSelect: (id: string) => void;
  /** How a provider code reads; without it only the built-in names are known. */
  providerName?: (provider: string) => string;
};

export type RouterModelDetailDrawerProps = {
  modelId: string | null;
  onClose: () => void;
  providerName?: (provider: string) => string;
};

export type RouterModelDetailRowProps = {
  label: string;
  value: ReactElement | string;
};
