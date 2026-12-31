import type { ModelAccessor } from '@prisma/orm-postgres/orm-client';

import {
  type Contract,
  type ModelDeploymentCreateInput,
  type RouterModelRegistryCreateInput,
  type RouterProvider,
} from '../../../generated/prisma';

/** A deployment considered when resolving a chain alias. */
export interface AliasMatchCandidate {
  deploymentId: string;
  provider: RouterProvider;
  providerModelId: string;
}

/** One model as connector-service reports it. */
export interface DiscoveredModel {
  provider: string;
  adapterFamily?: string;
  modelKey: string;
  displayName: string;
  family?: string;
  contextWindowTokens?: number;
  maxOutputTokens?: number;
}

export interface DiscoveryImportResult {
  definitionsCreated: number;
  deploymentsCreated: number;
  skipped: number;
}

export interface AliasResolutionResult {
  resolved: number;
  unresolved: readonly UnresolvedAlias[];
}

export interface UnresolvedAlias {
  entryId: string;
  order: number;
  provider: RouterProvider;
  alias: string;
}

/** The two rows one discovered model stores. */
export type ModelImportRow = {
  definition: RouterModelRegistryCreateInput;
  deployment: Omit<ModelDeploymentCreateInput, 'definitionId'>;
};

/** The two columns of a model a key filter reads; every keyed table types them as the registry does. */
export type KeyedModel = Pick<
  ModelAccessor<Contract, 'RouterModelRegistry', 'public'>,
  'provider' | 'modelKey'
>;
