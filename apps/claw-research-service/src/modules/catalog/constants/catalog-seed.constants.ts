import { CATALOG_SEED_EUROPE } from './catalog-seed-europe.constants';
import { CATALOG_SEED_MIDDLE_EAST } from './catalog-seed-middle-east.constants';
import { CATALOG_SEED_ASIA } from './catalog-seed-asia.constants';
import { CATALOG_SEED_AMERICAS } from './catalog-seed-americas.constants';
import { CATALOG_SEED_AFRICA } from './catalog-seed-africa.constants';
import { CATALOG_SEED_OCEANIA } from './catalog-seed-oceania.constants';
import { CATALOG_SEED_WORLD } from './catalog-seed-world.constants';
import { CATALOG_SEED_ADDITIONS } from './catalog-seed-additions.constants';

/** Every seed line of every region, in one list. */
export const CATALOG_SEED_LINES: readonly string[] = [
  ...CATALOG_SEED_EUROPE,
  ...CATALOG_SEED_MIDDLE_EAST,
  ...CATALOG_SEED_ASIA,
  ...CATALOG_SEED_AMERICAS,
  ...CATALOG_SEED_AFRICA,
  ...CATALOG_SEED_OCEANIA,
  ...CATALOG_SEED_WORLD,
  ...CATALOG_SEED_ADDITIONS,
];
