#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/4be2b3c4901fc3dbcb01005fccca9d75b6584d7d30e30b574177f350eb71efc5/contract';
import endContract from '../../snapshots/4be2b3c4901fc3dbcb01005fccca9d75b6584d7d30e30b574177f350eb71efc5/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/baf7e94733e831f502e47979017e54d4f01fba428d3aa9ecffba28eb44d3d066/contract';
import startContract from '../../snapshots/baf7e94733e831f502e47979017e54d4f01fba428d3aa9ecffba28eb44d3d066/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql , rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'clean.router_model_registry.modalities_in',
        label: 'Turn a NULL list in "router_model_registry"."modalities_in" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "router_model_registry" SET "modalities_in" = COALESCE(array_remove("modalities_in", NULL), '{}') WHERE "modalities_in" IS NULL OR array_position("modalities_in", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "router_model_registry" WHERE "modalities_in" IS NULL OR array_position("modalities_in", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.router_model_registry.modalities_out',
        label: 'Turn a NULL list in "router_model_registry"."modalities_out" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "router_model_registry" SET "modalities_out" = COALESCE(array_remove("modalities_out", NULL), '{}') WHERE "modalities_out" IS NULL OR array_position("modalities_out", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "router_model_registry" WHERE "modalities_out" IS NULL OR array_position("modalities_out", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.router_model_registry.domain_tags',
        label: 'Turn a NULL list in "router_model_registry"."domain_tags" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "router_model_registry" SET "domain_tags" = COALESCE(array_remove("domain_tags", NULL), '{}') WHERE "domain_tags" IS NULL OR array_position("domain_tags", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "router_model_registry" WHERE "domain_tags" IS NULL OR array_position("domain_tags", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.router_model_registry.not_recommended_for',
        label: 'Turn a NULL list in "router_model_registry"."not_recommended_for" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "router_model_registry" SET "not_recommended_for" = COALESCE(array_remove("not_recommended_for", NULL), '{}') WHERE "not_recommended_for" IS NULL OR array_position("not_recommended_for", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "router_model_registry" WHERE "not_recommended_for" IS NULL OR array_position("not_recommended_for", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.router_model_registry.domain_strengths',
        label: 'Turn a NULL list in "router_model_registry"."domain_strengths" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "router_model_registry" SET "domain_strengths" = COALESCE(array_remove("domain_strengths", NULL), '{}') WHERE "domain_strengths" IS NULL OR array_position("domain_strengths", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "router_model_registry" WHERE "domain_strengths" IS NULL OR array_position("domain_strengths", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.router_model_registry.role_strengths',
        label: 'Turn a NULL list in "router_model_registry"."role_strengths" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "router_model_registry" SET "role_strengths" = COALESCE(array_remove("role_strengths", NULL), '{}') WHERE "role_strengths" IS NULL OR array_position("role_strengths", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "router_model_registry" WHERE "role_strengths" IS NULL OR array_position("role_strengths", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.router_model_registry.weak_domains',
        label: 'Turn a NULL list in "router_model_registry"."weak_domains" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "router_model_registry" SET "weak_domains" = COALESCE(array_remove("weak_domains", NULL), '{}') WHERE "weak_domains" IS NULL OR array_position("weak_domains", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "router_model_registry" WHERE "weak_domains" IS NULL OR array_position("weak_domains", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.router_model_registry.best_for',
        label: 'Turn a NULL list in "router_model_registry"."best_for" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "router_model_registry" SET "best_for" = COALESCE(array_remove("best_for", NULL), '{}') WHERE "best_for" IS NULL OR array_position("best_for", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "router_model_registry" WHERE "best_for" IS NULL OR array_position("best_for", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.router_model_registry.avoid_for',
        label: 'Turn a NULL list in "router_model_registry"."avoid_for" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "router_model_registry" SET "avoid_for" = COALESCE(array_remove("avoid_for", NULL), '{}') WHERE "avoid_for" IS NULL OR array_position("avoid_for", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "router_model_registry" WHERE "avoid_for" IS NULL OR array_position("avoid_for", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.router_model_registry.language_strengths',
        label: 'Turn a NULL list in "router_model_registry"."language_strengths" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "router_model_registry" SET "language_strengths" = COALESCE(array_remove("language_strengths", NULL), '{}') WHERE "language_strengths" IS NULL OR array_position("language_strengths", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "router_model_registry" WHERE "language_strengths" IS NULL OR array_position("language_strengths", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.replay_cases.suspicious_reasons',
        label: 'Turn a NULL list in "replay_cases"."suspicious_reasons" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "replay_cases" SET "suspicious_reasons" = COALESCE(array_remove("suspicious_reasons", NULL), '{}') WHERE "suspicious_reasons" IS NULL OR array_position("suspicious_reasons", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "replay_cases" WHERE "suspicious_reasons" IS NULL OR array_position("suspicious_reasons", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.router_chain_entries.triggers',
        label: 'Turn a NULL list in "router_chain_entries"."triggers" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "router_chain_entries" SET "triggers" = COALESCE(array_remove("triggers", NULL), '{}') WHERE "triggers" IS NULL OR array_position("triggers", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "router_chain_entries" WHERE "triggers" IS NULL OR array_position("triggers", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.router_model_profiles.evaluator_versions',
        label: 'Turn a NULL list in "router_model_profiles"."evaluator_versions" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "router_model_profiles" SET "evaluator_versions" = COALESCE(array_remove("evaluator_versions", NULL), '{}') WHERE "evaluator_versions" IS NULL OR array_position("evaluator_versions", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "router_model_profiles" WHERE "evaluator_versions" IS NULL OR array_position("evaluator_versions", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.router_topic_profiles.evaluator_versions',
        label: 'Turn a NULL list in "router_topic_profiles"."evaluator_versions" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "router_topic_profiles" SET "evaluator_versions" = COALESCE(array_remove("evaluator_versions", NULL), '{}') WHERE "evaluator_versions" IS NULL OR array_position("evaluator_versions", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "router_topic_profiles" WHERE "evaluator_versions" IS NULL OR array_position("evaluator_versions", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.routing_decisions.reason_tags',
        label: 'Turn a NULL list in "routing_decisions"."reason_tags" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "routing_decisions" SET "reason_tags" = COALESCE(array_remove("reason_tags", NULL), '{}') WHERE "reason_tags" IS NULL OR array_position("reason_tags", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "routing_decisions" WHERE "reason_tags" IS NULL OR array_position("reason_tags", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.routing_outcome_records.issue_tags',
        label: 'Turn a NULL list in "routing_outcome_records"."issue_tags" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "routing_outcome_records" SET "issue_tags" = COALESCE(array_remove("issue_tags", NULL), '{}') WHERE "issue_tags" IS NULL OR array_position("issue_tags", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "routing_outcome_records" WHERE "issue_tags" IS NULL OR array_position("issue_tags", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.taxonomy_roles.capabilities',
        label: 'Turn a NULL list in "taxonomy_roles"."capabilities" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "taxonomy_roles" SET "capabilities" = COALESCE(array_remove("capabilities", NULL), '{}') WHERE "capabilities" IS NULL OR array_position("capabilities", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "taxonomy_roles" WHERE "capabilities" IS NULL OR array_position("capabilities", NULL) IS NOT NULL)` }],
      }),
      this.setNotNull({ schema: 'public', table: 'replay_cases', column: 'suspicious_reasons' }),
      this.setDefault({
        schema: 'public',
        table: 'replay_cases',
        column: col('suspicious_reasons', 'text[]', {
          default: lit([]),
          codecRef: { codecId: 'pg/text@1', many: true },
        }),
      }),
      this.setNotNull({ schema: 'public', table: 'router_chain_entries', column: 'triggers' }),
      this.setNotNull({ schema: 'public', table: 'routing_decisions', column: 'reason_tags' }),
      this.setDefault({
        schema: 'public',
        table: 'routing_decisions',
        column: col('reason_tags', 'text[]', {
          default: lit([]),
          codecRef: { codecId: 'pg/text@1', many: true },
        }),
      }),
      this.setNotNull({ schema: 'public', table: 'routing_outcome_records', column: 'issue_tags' }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'replay_cases',
        constraint: 'replay_cases_suspicious_reasons_elem_not_null_28c601d3',
        expression: sql`array_position("suspicious_reasons", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'router_chain_entries',
        constraint: 'router_chain_entries_triggers_elem_not_null_a585421e',
        expression: sql`array_position("triggers", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'router_model_profiles',
        constraint: 'router_model_profiles_evaluator_versions_elem_not_null_f7f63bd7',
        expression: sql`array_position("evaluator_versions", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'router_model_registry',
        constraint: 'router_model_registry_avoid_for_elem_not_null_6292feff',
        expression: sql`array_position("avoid_for", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'router_model_registry',
        constraint: 'router_model_registry_best_for_elem_not_null_5e353f10',
        expression: sql`array_position("best_for", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'router_model_registry',
        constraint: 'router_model_registry_domain_strengths_elem_not_null_3ece052a',
        expression: sql`array_position("domain_strengths", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'router_model_registry',
        constraint: 'router_model_registry_domain_tags_elem_not_null_89d4bdc7',
        expression: sql`array_position("domain_tags", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'router_model_registry',
        constraint: 'router_model_registry_language_strengths_elem_not_null_720f3642',
        expression: sql`array_position("language_strengths", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'router_model_registry',
        constraint: 'router_model_registry_modalities_in_elem_not_null_92ff39f8',
        expression: sql`array_position("modalities_in", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'router_model_registry',
        constraint: 'router_model_registry_modalities_out_elem_not_null_c37dc6bd',
        expression: sql`array_position("modalities_out", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'router_model_registry',
        constraint: 'router_model_registry_not_recommended_for_elem_not_nul_99663962',
        expression: sql`array_position("not_recommended_for", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'router_model_registry',
        constraint: 'router_model_registry_role_strengths_elem_not_null_ee275403',
        expression: sql`array_position("role_strengths", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'router_model_registry',
        constraint: 'router_model_registry_weak_domains_elem_not_null_ffa749a1',
        expression: sql`array_position("weak_domains", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'router_topic_profiles',
        constraint: 'router_topic_profiles_evaluator_versions_elem_not_null_f7f63bd7',
        expression: sql`array_position("evaluator_versions", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'routing_decisions',
        constraint: 'routing_decisions_reason_tags_elem_not_null_23cf16aa',
        expression: sql`array_position("reason_tags", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'routing_outcome_records',
        constraint: 'routing_outcome_records_issue_tags_elem_not_null_e5da5e6d',
        expression: sql`array_position("issue_tags", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'taxonomy_roles',
        constraint: 'taxonomy_roles_capabilities_elem_not_null_7648f0ee',
        expression: sql`array_position("capabilities", NULL) IS NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
