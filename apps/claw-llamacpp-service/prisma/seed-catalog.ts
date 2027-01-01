/**
 * Manual catalog seed script. The same entries are auto-upserted on app
 * boot by `CatalogBootstrapService`, so running this is only needed when
 * you want to refresh the catalog outside a service restart.
 *
 * Run via:
 *   cd apps/claw-llamacpp-service && npm run seed:catalog
 */
import { createPrismaDatabase } from '../src/generated/prisma/client';
import { FRONTIER_CATALOG_ENTRIES } from '../src/modules/catalog/constants/frontier-catalog-entries.constants';

const database = createPrismaDatabase(process.env['LLAMACPP_DATABASE_URL'] ?? '');

async function main(): Promise<void> {
  console.warn(`Seeding ${FRONTIER_CATALOG_ENTRIES.length} frontier catalog entries...`);
  for (const entry of FRONTIER_CATALOG_ENTRIES) {
    await database.orm.public.FrontierCatalogEntry.upsert({
      conflictOn: ['name', 'tag'],
      create: { ...entry },
      update: { ...entry },
    });
  }
  console.warn('Catalog seed complete.');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => {
    void database.close();
  });
