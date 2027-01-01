import { readdirSync, readFileSync } from 'node:fs';

// Schema-contract tests. The definition/deployment split carries invariants that
// are cheap to break in a later migration and expensive to notice: a destructive
// statement slipping into an "additive" migration, OLLAMA_CLOUD collapsing back
// into OLLAMA, or a seeded deployment defaulting to ACTIVE and becoming eligible
// without ever being validated. None of these needs a live database to assert.

const MIGRATION_NAME = '20261231T1347_baseline';
const DEPLOYMENT_TABLES = ['capability_evidence', 'model_deployments'];

interface Operation {
  id: string;
  operationClass: string;
  execute: Array<{ sql: string }>;
}

const readSchema = (): string => readFileSync('prisma/contract.prisma', 'utf8');
const readOperations = (): Operation[] =>
  JSON.parse(
    readFileSync('prisma/migrations/app/20261231T1347_baseline/ops.json', 'utf8'),
  ) as Operation[];

/** Every statement the baseline runs for the two deployment tables. */
const deploymentSql = (): string =>
  readOperations()
    .filter((operation) => DEPLOYMENT_TABLES.some((table) => operation.id.includes(table)))
    .flatMap((operation) => operation.execute.map((step) => step.sql))
    .join('\n');

/** The text between `header` and the next closing brace, or nothing when the header is absent. */
const blockBody = (schema: string, header: string): string => {
  const start = schema.indexOf(header);
  return start === -1 ? '' : schema.slice(start + header.length, schema.indexOf('}', start));
};

const enumMembers = (schema: string, name: string): string[] =>
  blockBody(schema, `native_enum ${name} {`)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('/'))
    .map((line) => line.split('=')[0]?.trim() ?? '');

describe('model deployment schema contract', () => {
  describe('the deployment migration is additive', () => {
    const sql = deploymentSql();

    // The pack mandates additive migrations over destructive rewrites, and this
    // one runs against a populated production registry.
    it.each(['DROP', 'TRUNCATE', 'DELETE FROM', 'ALTER COLUMN', 'RENAME'])(
      'contains no %s statement',
      (keyword) => {
        expect(sql.toUpperCase()).not.toContain(keyword);
      },
    );

    // ALTER TABLE is permitted only to hang foreign keys on the two new tables.
    // Touching an existing table would make the migration non-additive.
    it('only alters the tables it created', () => {
      const altered = [...sql.matchAll(/ALTER TABLE (?:"public"\.)?"([a-z_]+)"/g)].map((m) => m[1]);
      const created = [...sql.matchAll(/CREATE TABLE (?:"public"\.)?"([a-z_]+)"/g)].map(
        (m) => m[1],
      );

      expect(created.sort()).toEqual(DEPLOYMENT_TABLES);
      for (const table of altered) {
        expect(created).toContain(table);
      }
    });
  });

  describe('provider identity', () => {
    const schema = readSchema();

    // connector-service rewrites any localhost Ollama base URL to
    // https://ollama.com/api, so a single OLLAMA identifier was covering both a
    // local runtime and a third-party endpoint with different privacy and
    // billing. They must stay separable.
    it('distinguishes local OLLAMA from OLLAMA_CLOUD', () => {
      const members = enumMembers(schema, 'RouterProvider');

      expect(members).toContain('OLLAMA');
      expect(members).toContain('OLLAMA_CLOUD');
      expect(members).toContain('GEMINI');
    });
  });

  describe('deployment eligibility defaults', () => {
    const schema = readSchema();

    // A seed writes a bootstrap alias, not a verified endpoint. Defaulting to
    // ACTIVE would let an unvalidated — possibly retired — model id become
    // routable the moment it is seeded.
    it('defaults a new deployment to REQUIRES_VALIDATION', () => {
      const model = schema.match(/model ModelDeployment \{([\s\S]*?)\n\}/);
      expect(model).not.toBeNull();
      expect(model?.[1]).toMatch(
        /activationState\s+pg\.enum\(DeploymentActivationState\)\s+@default\("REQUIRES_VALIDATION"\)/,
      );
    });

    // connectorId and runtimeId are both nullable, and Postgres treats NULLs as
    // distinct — a composite unique across them would silently admit duplicate
    // local deployments. The identity is therefore one explicit column.
    it('enforces deployment identity through a single unique key column', () => {
      const model = schema.match(/model ModelDeployment \{([\s\S]*?)\n\}/);
      expect(model?.[1]).toMatch(/deploymentKey\s+String\s+@map/);
      expect(model?.[1]).toContain(
        '@@index([deploymentKey], map: "model_deployments_deployment_key_key", unique: true)',
      );
    });
  });

  describe('capability evidence provenance', () => {
    const schema = readSchema();
    const model = schema.match(/model CapabilityEvidence \{([\s\S]*?)\n\}/);

    // An unsourced boolean cannot be discounted, expired, or audited. Every
    // claim carries where it came from, how confident it is, and when it was seen.
    it.each(['source', 'confidence', 'observedAt', 'expiresAt'])(
      'requires a %s field on every claim',
      (field) => {
        expect(model?.[1]).toContain(field);
      },
    );

    it('separates declared capability from measured capability', () => {
      const members = enumMembers(schema, 'EvidenceSource');

      expect(members).toContain('PROVIDER_DECLARED');
      expect(members).toContain('LAB_MEASURED');
    });
  });

  describe('migration history', () => {
    const operationIds = (): string[] => readOperations().map((operation) => operation.id);

    it('is present in the migration history', () => {
      expect(readdirSync('prisma/migrations/app')).toContain(MIGRATION_NAME);
      expect(operationIds()).toContain('table.model_deployments');
    });

    // The deployment tables hold a foreign key to router_model_registry, so
    // that table has to exist before the key is added.
    it('sorts after every migration that predates it', () => {
      const ids = operationIds();
      const registry = ids.indexOf('table.router_model_registry');
      const foreignKey = ids.indexOf(
        'foreignKey.model_deployments.model_deployments_definition_id_fkey',
      );

      expect(registry).toBeGreaterThan(-1);
      expect(foreignKey).toBeGreaterThan(registry);
    });
  });
});
