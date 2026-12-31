#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/4609bb78de262c40124c76c0b72377c69e7d651b560c3d2d5ee438a9f4b8a2b9/contract';
import startContract from '../../snapshots/4609bb78de262c40124c76c0b72377c69e7d651b560c3d2d5ee438a9f4b8a2b9/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/ac2f1865aa207d843597668c010f6d0a53e98a4e9b43ea5b69f757336cd2b1e4/contract';
import endContract from '../../snapshots/ac2f1865aa207d843597668c010f6d0a53e98a4e9b43ea5b69f757336cd2b1e4/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql , rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'clean.incidents.affected_versions',
        label: 'Turn a NULL list in "incidents"."affected_versions" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "incidents" SET "affected_versions" = COALESCE(array_remove("affected_versions", NULL), '{}') WHERE "affected_versions" IS NULL OR array_position("affected_versions", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "incidents" WHERE "affected_versions" IS NULL OR array_position("affected_versions", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.fix_requests.changed_files',
        label: 'Turn a NULL list in "fix_requests"."changed_files" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "fix_requests" SET "changed_files" = COALESCE(array_remove("changed_files", NULL), '{}') WHERE "changed_files" IS NULL OR array_position("changed_files", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "fix_requests" WHERE "changed_files" IS NULL OR array_position("changed_files", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.incident_events.sanitizer_flags',
        label: 'Turn a NULL list in "incident_events"."sanitizer_flags" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "incident_events" SET "sanitizer_flags" = COALESCE(array_remove("sanitizer_flags", NULL), '{}') WHERE "sanitizer_flags" IS NULL OR array_position("sanitizer_flags", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "incident_events" WHERE "sanitizer_flags" IS NULL OR array_position("sanitizer_flags", NULL) IS NOT NULL)` }],
      }),
      this.setNotNull({ schema: 'public', table: 'fix_requests', column: 'changed_files' }),
      this.setNotNull({ schema: 'public', table: 'incident_events', column: 'sanitizer_flags' }),
      this.setNotNull({ schema: 'public', table: 'incidents', column: 'affected_versions' }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'fix_requests',
        constraint: 'fix_requests_changed_files_elem_not_null_e3d7c994',
        expression: sql`array_position("changed_files", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'incident_events',
        constraint: 'incident_events_sanitizer_flags_elem_not_null_3f5de652',
        expression: sql`array_position("sanitizer_flags", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'incidents',
        constraint: 'incidents_affected_versions_elem_not_null_dad84145',
        expression: sql`array_position("affected_versions", NULL) IS NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
