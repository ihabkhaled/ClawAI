'use strict';

// The database client of the seeds. They run under plain `node`, so the contract is read from disk:
// the built copy in dist/ when there is one, else the source copy.

const fs = require('node:fs');
const path = require('node:path');
const { default: postgres } = require('@prisma/orm-postgres/runtime');
const { contractFromJson } = require('@prisma/orm-postgres/static');

// invariant(database-safety): same limit as the service's client; a longer transaction holds its locks.
const TRANSACTION_TIMEOUT_MS = 5_000;

function contractPath() {
  const [built, source] = ['dist', 'src'].map((root) =>
    path.resolve(__dirname, '..', root, 'generated', 'prisma', 'contract.json'),
  );
  return fs.existsSync(built) ? built : source;
}

/** The caller closes the client. */
function createSeedClient(url) {
  const contract = contractFromJson(JSON.parse(fs.readFileSync(contractPath(), 'utf8')));
  return postgres({ contract, url, transactionOptions: { timeout: TRANSACTION_TIMEOUT_MS } });
}

module.exports = { createSeedClient };
