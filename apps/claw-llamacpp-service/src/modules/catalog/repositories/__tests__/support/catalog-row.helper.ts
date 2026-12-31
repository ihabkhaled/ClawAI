import { randomUUID } from 'node:crypto';

import { ModelCategory, QualityTier } from '../../../../../common/enums';
import type { CatalogRepository } from '../../catalog.repository';

/** A complete catalog row under a name of its own. */
export function catalogRow(
  over: Partial<Parameters<CatalogRepository['createImported']>[0]> = {},
): Parameters<CatalogRepository['createImported']>[0] {
  const name = `model-${randomUUID()}`;
  return {
    name,
    tag: 'Q4',
    displayName: name,
    category: ModelCategory.CODING,
    description: 'a test model',
    parameterCount: '7B',
    totalParamsB: 7,
    activeParamsB: 7,
    contextLength: 8192,
    capabilities: ['code'],
    license: 'apache-2.0',
    huggingfaceRepo: 'org/repo',
    filePattern: '*.gguf',
    fileSizeBytes: 5_000_000_000n,
    requiredRamGb: 8,
    recommendedRamGb: 16,
    requiredDiskGb: 6,
    recommendedGpuVramGb: 0,
    qualityTier: QualityTier.BALANCED,
    sourceUrl: 'https://huggingface.co/org/repo',
    ...over,
  };
}
