// The database client the seeds use. The contract comes from dist/ (the production
// image ships no src/) or, in a checkout that was never built, from src/.
const fs = require('node:fs');
const path = require('node:path');
const postgres = require('@prisma/orm-postgres/runtime').default;
const { contractFromJson } = require('@prisma/orm-postgres/static');

function loadContract() {
  const candidates = ['dist', 'src'].map((root) =>
    path.resolve(__dirname, '..', root, 'generated', 'prisma', 'contract.json'),
  );
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (found === undefined) {
    throw new Error(`No contract.json found; looked in ${candidates.join(' and ')}`);
  }
  return contractFromJson(JSON.parse(fs.readFileSync(found, 'utf8')));
}

/** The caller closes the client with `close()` when it is done. */
function createSeedClient() {
  const url = process.env.ROUTING_DATABASE_URL;
  if (!url) {
    // Failing loudly beats seeding nothing quietly: an empty price table is
    // invisible until a user is refused or over-charged by a fallback rate.
    throw new Error('ROUTING_DATABASE_URL is not set, so nothing can be seeded');
  }
  return postgres({ contract: loadContract(), url });
}

module.exports = { createSeedClient };
