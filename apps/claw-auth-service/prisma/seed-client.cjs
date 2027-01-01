'use strict';

// The database client of the seeds. They run under plain `node`, so the contract is read from disk:
// the built copy in dist/ when there is one, else the source copy.

const fs = require('node:fs');
const path = require('node:path');
const { default: postgres, BigNumber } = require('@prisma/orm-postgres/runtime');
const { contractFromJson } = require('@prisma/orm-postgres/static');

// invariant(database-safety): same limit as the service's client; a longer transaction holds its locks.
const TRANSACTION_TIMEOUT_MS = 5_000;

const DECIMAL_PLAN_COLUMNS = ['priceMonthly', 'priceYearly'];
const BIGINT_PLAN_COLUMNS = [
  'creditConnectorFreeBudgetMicroUsd',
  'creditConnectorFreeMaxModelOutputMicroUsd',
  'monthlyProviderCostCeilingMicroUsd',
  'maxCostPerCallMicroUsd',
];

function contractPath() {
  const [built, source] = ['dist', 'src'].map((root) =>
    path.resolve(__dirname, '..', root, 'generated', 'prisma', 'contract.json'),
  );
  return fs.existsSync(built) ? built : source;
}

function createSeedClient(url) {
  const contract = contractFromJson(JSON.parse(fs.readFileSync(contractPath(), 'utf8')));
  return postgres({ contract, url, transactionOptions: { timeout: TRANSACTION_TIMEOUT_MS } });
}

/** The client writes money columns as BigNumber and bigint only; the seed definitions hold numbers. */
function planColumnValues(data) {
  const values = { ...data };
  for (const column of DECIMAL_PLAN_COLUMNS) {
    if (typeof values[column] === 'number') values[column] = new BigNumber(values[column]);
  }
  for (const column of BIGINT_PLAN_COLUMNS) {
    if (typeof values[column] === 'number') values[column] = BigInt(values[column]);
  }
  return values;
}

module.exports = { createSeedClient, planColumnValues };
