import { type PlatformSeed } from '../../types/platform-seed.types';
import { CODE_AND_CI_PLATFORM_SEEDS } from './code-and-ci.seeds';
import { PROJECT_MANAGEMENT_PLATFORM_SEEDS } from './project-management.seeds';
import { DOCUMENTS_AND_COMMUNICATION_PLATFORM_SEEDS } from './documents-and-communication.seeds';
import { DESIGN_AND_DIAGRAMS_PLATFORM_SEEDS } from './design-and-diagrams.seeds';
import { CLOUD_AND_DATABASE_PLATFORM_SEEDS } from './cloud-and-database.seeds';
import { DATA_BUSINESS_AND_AI_PLATFORM_SEEDS } from './data-business-and-ai.seeds';
import { DEVELOPER_AND_QUALITY_PLATFORM_SEEDS } from './developer-and-quality.seeds';

/** Every platform seed, all groups. */
export const PLATFORM_SEEDS: readonly PlatformSeed[] = [
  ...CODE_AND_CI_PLATFORM_SEEDS,
  ...PROJECT_MANAGEMENT_PLATFORM_SEEDS,
  ...DOCUMENTS_AND_COMMUNICATION_PLATFORM_SEEDS,
  ...DESIGN_AND_DIAGRAMS_PLATFORM_SEEDS,
  ...CLOUD_AND_DATABASE_PLATFORM_SEEDS,
  ...DATA_BUSINESS_AND_AI_PLATFORM_SEEDS,
  ...DEVELOPER_AND_QUALITY_PLATFORM_SEEDS,
];

/** The seed of a platform by slug, for the facts a manifest does not carry (sign-in mode, tools curated as READ). */
export const PLATFORM_SEED_BY_SLUG: ReadonlyMap<string, PlatformSeed> = new Map(
  PLATFORM_SEEDS.map((seed) => [seed.slug, seed]),
);
