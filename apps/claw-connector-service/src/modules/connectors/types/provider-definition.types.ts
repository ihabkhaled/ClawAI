import type { ConnectorProviderDefinition, ProviderAdapterFamily } from '../../../generated/prisma';

/** A definition with its connectors, each with how many models it has. */
export type ProviderDefinitionRecord = ConnectorProviderDefinition & {
  connectors: Array<{ id: string; models: number }>;
};

export interface ProviderDefinitionFilters {
  search?: string;
  isActive?: boolean;
  isBuiltIn?: boolean;
  adapterFamily?: ProviderAdapterFamily;
}

export interface ProviderDefinitionListItem extends ConnectorProviderDefinition {
  connectorCount: number;
  modelCount: number;
}

export interface ProviderDefinitionActor {
  id: string;
}

export interface ProviderDefinitionDependencies {
  connectorCount: number;
  modelCount: number;
}

export interface ProviderDefinitionListResult {
  data: ProviderDefinitionListItem[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}
