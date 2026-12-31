#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/704b3c68c042d7c18e346be959ef16f84d3be148ba8722b685a6da0ae314de54/contract';
import endContract from '../../snapshots/704b3c68c042d7c18e346be959ef16f84d3be148ba8722b685a6da0ae314de54/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  fn,
  lit,
  primaryKey,
  sql,
  rawSql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'CheckoutSessionPurpose',
        members: ['NEW_SUBSCRIPTION', 'UPGRADE', 'RENEWAL', 'PAYMENT_METHOD_SETUP', 'CREDIT_TOPUP'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'InvoiceDeliveryStatus',
        members: ['PENDING', 'DELIVERED', 'FAILED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'RefundStatus',
        members: ['PENDING', 'SUCCEEDED', 'FAILED'],
      }),
      this.createTable({
        schema: 'public',
        table: 'billing_customers',
        columns: [
          col('billing_email', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('encrypted_gateway_customer_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('encryption_key_version', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('gateway', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('ACTIVE'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'checkout_sessions',
        columns: [
          col('base_amount_minor', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('base_currency', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('billing_email', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('billing_interval', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('charge_amount_minor', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('charge_currency', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('completed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('credit_micro_usd', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('credit_package_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('credit_package_version_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('expires_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('failure_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('fx_final_rate_scaled', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('fx_quote_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('gateway', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('hosted_checkout_url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idempotency_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('payment_method_consented_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('plan_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('plan_price_version_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('plan_slug', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('proration_quote_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('provider_order_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('purpose', '"CheckoutSessionPurpose"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'CheckoutSessionPurpose' } },
          }),
          col('state_nonce', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('subscription_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('verified_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'fx_quotes',
        columns: [
          col('base_currency', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('expires_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('fetched_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('final_rate_scaled', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('quote_currency', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('safety_margin_bps', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('source', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('source_rate_scaled', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'gateway_configurations',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('encrypted_credentials', 'jsonb', {
            notNull: true,
            default: lit({}),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('encryption_key_version', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('gateway', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_enabled', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('mode', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('options', 'jsonb', {
            notNull: true,
            default: lit({}),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'gateway_plan_mappings',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('gateway', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('gateway_plan_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('gateway_product_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('plan_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('plan_price_version_id', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('plan_slug', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'idempotency_records',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('expires_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('operation', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('request_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('response_json', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('response_status_code', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'inbox_events',
        columns: [
          col('error_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('event_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('pattern', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('processed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('producer', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('received_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'invoice_deliveries',
        columns: [
          col('attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('available_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('delivered_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('invoice_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('last_error_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('recipient_email', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"InvoiceDeliveryStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'InvoiceDeliveryStatus' } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'invoice_lines',
        columns: [
          col('amount_minor', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('description', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('invoice_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('quantity', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('sort_order', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'invoices',
        columns: [
          col('amount_paid_minor', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('amount_refunded_minor', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('currency', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('discount_minor', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('issued_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('number', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('paid_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('period_end', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('period_start', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('subscription_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('subtotal_minor', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('tax_minor', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('total_minor', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'outbox_events',
        columns: [
          col('aggregate_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('aggregate_type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('available_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('event_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('last_error_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('pattern', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('payload_json', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('published_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'payment_methods',
        columns: [
          col('billing_customer_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('brand', 'character varying(32)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 32 } },
          }),
          col('consented_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('deleted_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('encrypted_token', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('encryption_key_version', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('expiry_month', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('expiry_year', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('gateway', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_default', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('last4', 'character varying(4)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 4 } },
          }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('token_blind_index', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'payment_transactions',
        columns: [
          col('amount_minor', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('captured_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('checkout_session_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('currency', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('failure_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('fx_snapshot_json', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('gateway', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idempotency_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('price_snapshot_json', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('provider_amount_minor', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('provider_currency', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('provider_order_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('provider_transaction_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('refunded_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('reverses_transaction_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('subscription_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'proration_quotes',
        columns: [
          col('amount_due_minor', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('consumed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('currency', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('current_amount_minor', 'int4', {
            notNull: true,
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('current_plan_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('current_plan_price_version_id', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('current_plan_slug', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('effective_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('expires_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_scheduled_for_period_end', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('remaining_ratio_scaled', 'int4', {
            notNull: true,
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('scheduled_effective_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('subscription_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('target_amount_minor', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('target_billing_interval', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('target_plan_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('target_plan_price_version_id', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('target_plan_slug', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('target_remaining_charge_minor', 'int4', {
            notNull: true,
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('unused_current_credit_minor', 'int4', {
            notNull: true,
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'reconciliation_divergences',
        columns: [
          col('classification', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('entity_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('entity_type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('gateway', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('local_status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('provider_status', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('repaired_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('resolution', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('run_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'reconciliation_runs',
        columns: [
          col('completed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('error_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('quarantined_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('repaired_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('scanned_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('started_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('unprocessed_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'refund_resolutions',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('note', 'character varying(500)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 500 } },
          }),
          col('outcome', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('provider_reference', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('refund_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('resolved_by_user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'refunds',
        columns: [
          col('amount_minor', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('automatic', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('completed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('currency', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('failure_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('gateway', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idempotency_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('invoice_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('next_attempt_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('payment_transaction_id', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('provider_amount_minor', 'int4', {
            notNull: true,
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('provider_currency', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('provider_idempotency_key', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('provider_refund_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'character varying(500)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 500 } },
          }),
          col('requested_by_user_id', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('status', '"RefundStatus"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'RefundStatus' } },
          }),
          col('subscription_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'seed_executions',
        columns: [
          col('checksum', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('completed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('error', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('started_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'subscriptions',
        columns: [
          col('amount_minor', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('billing_customer_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('billing_interval', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('cancel_at_period_end', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('cancelled_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('currency', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('current_period_end', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('current_period_start', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('encrypted_gateway_subscription_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('encryption_key_version', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('entitlement_valid_until', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('gateway', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('gateway_subscription_lookup_hash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('grace_period_ends_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('past_due_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('plan_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('plan_price_version_id', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('plan_slug', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('scheduled_amount_minor', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('scheduled_billing_interval', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('scheduled_change_reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('scheduled_effective_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('scheduled_plan_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('scheduled_plan_price_version_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('scheduled_plan_slug', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('unique_active_key', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'tunable_setting_history',
        columns: [
          col('action', 'character varying(16)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 16 } },
          }),
          col('actor_user_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('key', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('new_value', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('old_value', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'character varying(500)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 500 } },
          }),
          col('version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'tunable_settings',
        columns: [
          col('default_hash', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('key', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('updated_by_user_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('value', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'webhook_events',
        columns: [
          col('attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('error_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('event_type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('gateway', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('payload_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('processed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('provider_event_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('received_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('related_subscription_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('related_transaction_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('signature_valid', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'billing_customers',
        index: 'billing_customers_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'billing_customers',
        index: 'billing_customers_user_id_gateway_key',
        columns: ['user_id', 'gateway'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'billing_customers',
        index: 'billing_customers_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'checkout_sessions',
        index: 'checkout_sessions_expires_at_idx',
        columns: ['expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'checkout_sessions',
        index: 'checkout_sessions_gateway_provider_order_id_key',
        columns: ['gateway', 'provider_order_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'checkout_sessions',
        index: 'checkout_sessions_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'checkout_sessions',
        index: 'checkout_sessions_user_id_idempotency_key_key',
        columns: ['user_id', 'idempotency_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'checkout_sessions',
        index: 'checkout_sessions_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'fx_quotes',
        index: 'fx_quotes_base_currency_quote_currency_expires_at_idx',
        columns: ['base_currency', 'quote_currency', 'expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'gateway_configurations',
        index: 'gateway_configurations_gateway_key',
        columns: ['gateway'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'gateway_configurations',
        index: 'gateway_configurations_is_enabled_idx',
        columns: ['is_enabled'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'gateway_plan_mappings',
        index: 'gateway_plan_mappings_gateway_gateway_plan_id_key',
        columns: ['gateway', 'gateway_plan_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'gateway_plan_mappings',
        index: 'gateway_plan_mappings_gateway_plan_price_version_id_key',
        columns: ['gateway', 'plan_price_version_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'gateway_plan_mappings',
        index: 'gateway_plan_mappings_plan_id_idx',
        columns: ['plan_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'idempotency_records',
        index: 'idempotency_records_expires_at_idx',
        columns: ['expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'idempotency_records',
        index: 'idempotency_records_user_id_operation_key_key',
        columns: ['user_id', 'operation', 'key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'inbox_events',
        index: 'inbox_events_event_id_key',
        columns: ['event_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'inbox_events',
        index: 'inbox_events_received_at_idx',
        columns: ['received_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'inbox_events',
        index: 'inbox_events_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'invoice_deliveries',
        index: 'invoice_deliveries_invoice_id_key',
        columns: ['invoice_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'invoice_deliveries',
        index: 'invoice_deliveries_status_available_at_idx',
        columns: ['status', 'available_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'invoice_lines',
        index: 'invoice_lines_invoice_id_idx',
        columns: ['invoice_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'invoices',
        index: 'invoices_issued_at_idx',
        columns: ['issued_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'invoices',
        index: 'invoices_number_key',
        columns: ['number'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'invoices',
        index: 'invoices_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'invoices',
        index: 'invoices_subscription_id_idx',
        columns: ['subscription_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'invoices',
        index: 'invoices_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'outbox_events',
        index: 'outbox_events_aggregate_type_aggregate_id_idx',
        columns: ['aggregate_type', 'aggregate_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'outbox_events',
        index: 'outbox_events_event_id_key',
        columns: ['event_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'outbox_events',
        index: 'outbox_events_status_available_at_idx',
        columns: ['status', 'available_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'payment_methods',
        index: 'payment_methods_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'payment_methods',
        index: 'payment_methods_user_id_gateway_token_blind_index_key',
        columns: ['user_id', 'gateway', 'token_blind_index'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'payment_methods',
        index: 'payment_methods_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'payment_transactions',
        index: 'payment_transactions_created_at_idx',
        columns: ['created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'payment_transactions',
        index: 'payment_transactions_gateway_provider_transaction_id_key',
        columns: ['gateway', 'provider_transaction_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'payment_transactions',
        index: 'payment_transactions_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'payment_transactions',
        index: 'payment_transactions_subscription_id_idx',
        columns: ['subscription_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'payment_transactions',
        index: 'payment_transactions_type_idx',
        columns: ['type'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'payment_transactions',
        index: 'payment_transactions_user_id_idempotency_key_key',
        columns: ['user_id', 'idempotency_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'proration_quotes',
        index: 'proration_quotes_expires_at_idx',
        columns: ['expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'proration_quotes',
        index: 'proration_quotes_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'proration_quotes',
        index: 'proration_quotes_subscription_id_idx',
        columns: ['subscription_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'proration_quotes',
        index: 'proration_quotes_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'reconciliation_divergences',
        index: 'reconciliation_divergences_classification_idx',
        columns: ['classification'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'reconciliation_divergences',
        index: 'reconciliation_divergences_entity_type_entity_id_idx',
        columns: ['entity_type', 'entity_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'reconciliation_divergences',
        index: 'reconciliation_divergences_resolution_idx',
        columns: ['resolution'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'reconciliation_divergences',
        index: 'reconciliation_divergences_run_id_entity_type_entity_id_classif',
        columns: ['run_id', 'entity_type', 'entity_id', 'classification'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'reconciliation_runs',
        index: 'reconciliation_runs_started_at_idx',
        columns: ['started_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'reconciliation_runs',
        index: 'reconciliation_runs_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'refund_resolutions',
        index: 'refund_resolutions_refund_id_key',
        columns: ['refund_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'refunds',
        index: 'refunds_automatic_status_next_attempt_at_idx',
        columns: ['automatic', 'status', 'next_attempt_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'refunds',
        index: 'refunds_created_at_idx',
        columns: ['created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'refunds',
        index: 'refunds_gateway_provider_refund_id_key',
        columns: ['gateway', 'provider_refund_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'refunds',
        index: 'refunds_payment_transaction_id_idx',
        columns: ['payment_transaction_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'refunds',
        index: 'refunds_requested_by_user_id_idempotency_key_key',
        columns: ['requested_by_user_id', 'idempotency_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'refunds',
        index: 'refunds_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'refunds',
        index: 'refunds_subscription_id_idx',
        columns: ['subscription_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'refunds',
        index: 'refunds_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'seed_executions',
        index: 'seed_executions_name_idx',
        columns: ['name'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'seed_executions',
        index: 'seed_executions_name_version_key',
        columns: ['name', 'version'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'seed_executions',
        index: 'seed_executions_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'subscriptions',
        index: 'subscriptions_current_period_end_idx',
        columns: ['current_period_end'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'subscriptions',
        index: 'subscriptions_gateway_gateway_subscription_lookup_hash_key',
        columns: ['gateway', 'gateway_subscription_lookup_hash'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'subscriptions',
        index: 'subscriptions_grace_period_ends_at_idx',
        columns: ['grace_period_ends_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'subscriptions',
        index: 'subscriptions_scheduled_effective_at_idx',
        columns: ['scheduled_effective_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'subscriptions',
        index: 'subscriptions_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'subscriptions',
        index: 'subscriptions_unique_active_key_key',
        columns: ['unique_active_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'subscriptions',
        index: 'subscriptions_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'tunable_setting_history',
        index: 'tunable_setting_history_actor_user_id_idx',
        columns: ['actor_user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'tunable_setting_history',
        index: 'tunable_setting_history_key_created_at_idx',
        columns: ['key', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'tunable_settings',
        index: 'tunable_settings_key_key',
        columns: ['key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'webhook_events',
        index: 'webhook_events_event_type_idx',
        columns: ['event_type'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'webhook_events',
        index: 'webhook_events_gateway_provider_event_id_key',
        columns: ['gateway', 'provider_event_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'webhook_events',
        index: 'webhook_events_received_at_idx',
        columns: ['received_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'webhook_events',
        index: 'webhook_events_status_idx',
        columns: ['status'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'checkout_sessions',
        foreignKey: {
          name: 'checkout_sessions_subscription_id_fkey',
          columns: ['subscription_id'],
          references: { schema: 'public', table: 'subscriptions', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'invoice_deliveries',
        foreignKey: {
          name: 'invoice_deliveries_invoice_id_fkey',
          columns: ['invoice_id'],
          references: { schema: 'public', table: 'invoices', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'invoice_lines',
        foreignKey: {
          name: 'invoice_lines_invoice_id_fkey',
          columns: ['invoice_id'],
          references: { schema: 'public', table: 'invoices', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'invoices',
        foreignKey: {
          name: 'invoices_subscription_id_fkey',
          columns: ['subscription_id'],
          references: { schema: 'public', table: 'subscriptions', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'payment_methods',
        foreignKey: {
          name: 'payment_methods_billing_customer_id_fkey',
          columns: ['billing_customer_id'],
          references: { schema: 'public', table: 'billing_customers', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'payment_transactions',
        foreignKey: {
          name: 'payment_transactions_subscription_id_fkey',
          columns: ['subscription_id'],
          references: { schema: 'public', table: 'subscriptions', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'payment_transactions',
        foreignKey: {
          name: 'payment_transactions_checkout_session_id_fkey',
          columns: ['checkout_session_id'],
          references: { schema: 'public', table: 'checkout_sessions', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'proration_quotes',
        foreignKey: {
          name: 'proration_quotes_subscription_id_fkey',
          columns: ['subscription_id'],
          references: { schema: 'public', table: 'subscriptions', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'reconciliation_divergences',
        foreignKey: {
          name: 'reconciliation_divergences_run_id_fkey',
          columns: ['run_id'],
          references: { schema: 'public', table: 'reconciliation_runs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'refund_resolutions',
        foreignKey: {
          name: 'refund_resolutions_refund_id_fkey',
          columns: ['refund_id'],
          references: { schema: 'public', table: 'refunds', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'refunds',
        foreignKey: {
          name: 'refunds_payment_transaction_id_fkey',
          columns: ['payment_transaction_id'],
          references: { schema: 'public', table: 'payment_transactions', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'refunds',
        foreignKey: {
          name: 'refunds_subscription_id_fkey',
          columns: ['subscription_id'],
          references: { schema: 'public', table: 'subscriptions', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'refunds',
        foreignKey: {
          name: 'refunds_invoice_id_fkey',
          columns: ['invoice_id'],
          references: { schema: 'public', table: 'invoices', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'subscriptions',
        foreignKey: {
          name: 'subscriptions_billing_customer_id_fkey',
          columns: ['billing_customer_id'],
          references: { schema: 'public', table: 'billing_customers', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
      // What a contract cannot state, exactly as the Prisma 7 migrations left it.
      rawSql({
        id: "function prevent_invoice_line_mutation()",
        label: "Create function prevent_invoice_line_mutation()",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'prevent_invoice_line_mutation')` }],
        execute: [{ description: 'create it', sql: `CREATE OR REPLACE FUNCTION public.prevent_invoice_line_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION USING
    ERRCODE = '23514',
    MESSAGE = 'issued invoice lines are immutable';
END;
$function$
` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'prevent_invoice_line_mutation')` }],
      }),
      rawSql({
        id: "function prevent_issued_invoice_mutation()",
        label: "Create function prevent_issued_invoice_mutation()",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'prevent_issued_invoice_mutation')` }],
        execute: [{ description: 'create it', sql: `CREATE OR REPLACE FUNCTION public.prevent_issued_invoice_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'issued invoices cannot be deleted';
  END IF;

  IF NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."number" IS DISTINCT FROM OLD."number"
    OR (
      NEW."user_id" IS DISTINCT FROM OLD."user_id"
      AND NOT (
        COALESCE(current_setting('claw.account_erasure', true), '') = 'on'
        AND NEW."user_id" LIKE 'erased:%'
      )
    )
    OR NEW."subscription_id" IS DISTINCT FROM OLD."subscription_id"
    OR NEW."currency" IS DISTINCT FROM OLD."currency"
    OR NEW."subtotal_minor" IS DISTINCT FROM OLD."subtotal_minor"
    OR NEW."discount_minor" IS DISTINCT FROM OLD."discount_minor"
    OR NEW."tax_minor" IS DISTINCT FROM OLD."tax_minor"
    OR NEW."total_minor" IS DISTINCT FROM OLD."total_minor"
    OR NEW."amount_paid_minor" IS DISTINCT FROM OLD."amount_paid_minor"
    OR NEW."period_start" IS DISTINCT FROM OLD."period_start"
    OR NEW."period_end" IS DISTINCT FROM OLD."period_end"
    OR NEW."issued_at" IS DISTINCT FROM OLD."issued_at"
    OR NEW."paid_at" IS DISTINCT FROM OLD."paid_at"
    OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
  THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'issued invoice facts are immutable';
  END IF;

  IF NEW."amount_refunded_minor" < OLD."amount_refunded_minor"
    OR NEW."amount_refunded_minor" > OLD."total_minor"
  THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'invoice refund totals must be monotonic and bounded';
  END IF;

  IF NEW."amount_refunded_minor" = OLD."amount_refunded_minor"
    AND NEW."status" IS DISTINCT FROM OLD."status"
  THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'invoice status cannot change without a refund';
  END IF;

  IF NEW."amount_refunded_minor" > OLD."amount_refunded_minor"
    AND NEW."status" IS DISTINCT FROM (
      CASE
        WHEN NEW."amount_refunded_minor" = OLD."total_minor" THEN 'REFUNDED'
        ELSE 'PARTIALLY_REFUNDED'
      END
    )
  THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'invoice refund status does not match its refunded total';
  END IF;

  RETURN NEW;
END;
$function$
` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'prevent_issued_invoice_mutation')` }],
      }),
      rawSql({
        id: "function enforce_refund_balance()",
        label: "Create function enforce_refund_balance()",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'enforce_refund_balance')` }],
        execute: [{ description: 'create it', sql: `CREATE OR REPLACE FUNCTION public.enforce_refund_balance()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  captured_amount INTEGER;
  captured_currency TEXT;
  captured_provider_amount INTEGER;
  captured_provider_currency TEXT;
  reserved_amount BIGINT;
  reserved_provider_amount BIGINT;
BEGIN
  IF NEW.status NOT IN ('PENDING', 'SUCCEEDED') THEN
    RETURN NEW;
  END IF;

  SELECT
      "amount_minor",
      "currency",
      COALESCE("provider_amount_minor", "amount_minor"),
      COALESCE("provider_currency", "currency")
    INTO
      captured_amount,
      captured_currency,
      captured_provider_amount,
      captured_provider_currency
    FROM "payment_transactions"
   WHERE "id" = NEW."payment_transaction_id"
     AND "type" IN ('CHARGE', 'RENEWAL', 'PRORATION_CHARGE', 'CREDIT_TOPUP')
     AND "status" = 'CAPTURED'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'refund target is not a captured charge';
  END IF;

  IF NEW."currency" <> captured_currency
     OR NEW."provider_currency" <> captured_provider_currency THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'refund currency does not match captured transaction';
  END IF;

  SELECT
      COALESCE(SUM("amount_minor"), 0),
      COALESCE(SUM("provider_amount_minor"), 0)
    INTO reserved_amount, reserved_provider_amount
    FROM "refunds"
   WHERE "payment_transaction_id" = NEW."payment_transaction_id"
     AND status IN ('PENDING', 'SUCCEEDED')
     AND "id" <> NEW."id";

  IF reserved_amount + NEW."amount_minor" > captured_amount
     OR reserved_provider_amount + NEW."provider_amount_minor" > captured_provider_amount THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'refund total exceeds captured transaction amount';
  END IF;

  RETURN NEW;
END;
$function$
` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'enforce_refund_balance')` }],
      }),
      rawSql({
        id: "refunds_amount_positive_check",
        label: "Add constraint \"refunds_amount_positive_check\" to \"refunds\"",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'refunds_amount_positive_check' AND conrelid = 'public.refunds'::regclass)` }],
        execute: [{ description: 'create it', sql: `ALTER TABLE refunds ADD CONSTRAINT "refunds_amount_positive_check" CHECK ((amount_minor > 0))` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'refunds_amount_positive_check' AND conrelid = 'public.refunds'::regclass)` }],
      }),
      rawSql({
        id: "refunds_currency_check",
        label: "Add constraint \"refunds_currency_check\" to \"refunds\"",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'refunds_currency_check' AND conrelid = 'public.refunds'::regclass)` }],
        execute: [{ description: 'create it', sql: `ALTER TABLE refunds ADD CONSTRAINT "refunds_currency_check" CHECK ((currency ~ '^[A-Z]{3}$'::text))` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'refunds_currency_check' AND conrelid = 'public.refunds'::regclass)` }],
      }),
      rawSql({
        id: "refunds_succeeded_provider_check",
        label: "Add constraint \"refunds_succeeded_provider_check\" to \"refunds\"",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'refunds_succeeded_provider_check' AND conrelid = 'public.refunds'::regclass)` }],
        execute: [{ description: 'create it', sql: `ALTER TABLE refunds ADD CONSTRAINT "refunds_succeeded_provider_check" CHECK (((status <> 'SUCCEEDED'::"RefundStatus") OR (provider_refund_id IS NOT NULL)))` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'refunds_succeeded_provider_check' AND conrelid = 'public.refunds'::regclass)` }],
      }),
      rawSql({
        id: "invoice_deliveries_attempts_nonnegative_check",
        label: "Add constraint \"invoice_deliveries_attempts_nonnegative_check\" to \"invoice_deliveries\"",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoice_deliveries_attempts_nonnegative_check' AND conrelid = 'public.invoice_deliveries'::regclass)` }],
        execute: [{ description: 'create it', sql: `ALTER TABLE invoice_deliveries ADD CONSTRAINT "invoice_deliveries_attempts_nonnegative_check" CHECK ((attempts >= 0))` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoice_deliveries_attempts_nonnegative_check' AND conrelid = 'public.invoice_deliveries'::regclass)` }],
      }),
      rawSql({
        id: "refunds_provider_amount_positive_check",
        label: "Add constraint \"refunds_provider_amount_positive_check\" to \"refunds\"",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'refunds_provider_amount_positive_check' AND conrelid = 'public.refunds'::regclass)` }],
        execute: [{ description: 'create it', sql: `ALTER TABLE refunds ADD CONSTRAINT "refunds_provider_amount_positive_check" CHECK ((provider_amount_minor > 0))` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'refunds_provider_amount_positive_check' AND conrelid = 'public.refunds'::regclass)` }],
      }),
      rawSql({
        id: "refunds_provider_currency_check",
        label: "Add constraint \"refunds_provider_currency_check\" to \"refunds\"",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'refunds_provider_currency_check' AND conrelid = 'public.refunds'::regclass)` }],
        execute: [{ description: 'create it', sql: `ALTER TABLE refunds ADD CONSTRAINT "refunds_provider_currency_check" CHECK ((provider_currency ~ '^[A-Z]{3}$'::text))` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'refunds_provider_currency_check' AND conrelid = 'public.refunds'::regclass)` }],
      }),
      rawSql({
        id: "refunds_attempts_non_negative_check",
        label: "Add constraint \"refunds_attempts_non_negative_check\" to \"refunds\"",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'refunds_attempts_non_negative_check' AND conrelid = 'public.refunds'::regclass)` }],
        execute: [{ description: 'create it', sql: `ALTER TABLE refunds ADD CONSTRAINT "refunds_attempts_non_negative_check" CHECK ((attempts >= 0))` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'refunds_attempts_non_negative_check' AND conrelid = 'public.refunds'::regclass)` }],
      }),
      rawSql({
        id: "subscriptions_scheduled_change_reason_check",
        label: "Add constraint \"subscriptions_scheduled_change_reason_check\" to \"subscriptions\"",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscriptions_scheduled_change_reason_check' AND conrelid = 'public.subscriptions'::regclass)` }],
        execute: [{ description: 'create it', sql: `ALTER TABLE subscriptions ADD CONSTRAINT "subscriptions_scheduled_change_reason_check" CHECK (((scheduled_change_reason IS NULL) OR (scheduled_change_reason = ANY (ARRAY['USER_REQUESTED_DOWNGRADE'::text, 'PLAN_RETIREMENT'::text]))))` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscriptions_scheduled_change_reason_check' AND conrelid = 'public.subscriptions'::regclass)` }],
      }),
      rawSql({
        id: "checkout_sessions_purpose_fields_check",
        label: "Add constraint \"checkout_sessions_purpose_fields_check\" to \"checkout_sessions\"",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'checkout_sessions_purpose_fields_check' AND conrelid = 'public.checkout_sessions'::regclass)` }],
        execute: [{ description: 'create it', sql: `ALTER TABLE checkout_sessions ADD CONSTRAINT "checkout_sessions_purpose_fields_check" CHECK ((((purpose = 'PAYMENT_METHOD_SETUP'::"CheckoutSessionPurpose") AND (plan_id IS NULL) AND (plan_slug IS NULL) AND (plan_price_version_id IS NULL) AND (billing_interval IS NULL) AND (base_amount_minor IS NOT NULL) AND (base_amount_minor > 0) AND (base_currency IS NOT NULL) AND (charge_amount_minor IS NOT NULL) AND (charge_amount_minor > 0) AND (charge_currency IS NOT NULL) AND (fx_quote_id IS NULL) AND (fx_final_rate_scaled IS NULL) AND (subscription_id IS NULL) AND (proration_quote_id IS NULL) AND (payment_method_consented_at IS NOT NULL) AND (credit_package_id IS NULL) AND (credit_package_version_id IS NULL) AND (credit_micro_usd IS NULL)) OR ((purpose = ANY (ARRAY['NEW_SUBSCRIPTION'::"CheckoutSessionPurpose", 'UPGRADE'::"CheckoutSessionPurpose", 'RENEWAL'::"CheckoutSessionPurpose"])) AND (plan_id IS NOT NULL) AND (plan_slug IS NOT NULL) AND (plan_price_version_id IS NOT NULL) AND (billing_interval IS NOT NULL) AND (base_amount_minor IS NOT NULL) AND (base_currency IS NOT NULL) AND (charge_amount_minor IS NOT NULL) AND (charge_currency IS NOT NULL) AND (credit_package_id IS NULL) AND (credit_package_version_id IS NULL) AND (credit_micro_usd IS NULL)) OR ((purpose = 'CREDIT_TOPUP'::"CheckoutSessionPurpose") AND (plan_id IS NULL) AND (plan_slug IS NULL) AND (plan_price_version_id IS NULL) AND (billing_interval IS NULL) AND (subscription_id IS NULL) AND (proration_quote_id IS NULL) AND (base_amount_minor IS NOT NULL) AND (base_amount_minor > 0) AND (base_currency IS NOT NULL) AND (charge_amount_minor IS NOT NULL) AND (charge_amount_minor > 0) AND (charge_currency IS NOT NULL) AND (credit_package_id IS NOT NULL) AND (credit_package_version_id IS NOT NULL) AND (credit_micro_usd IS NOT NULL) AND (credit_micro_usd > 0))))` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'checkout_sessions_purpose_fields_check' AND conrelid = 'public.checkout_sessions'::regclass)` }],
      }),
      rawSql({
        id: "trigger invoices_prevent_issued_update",
        label: "Create trigger invoices_prevent_issued_update",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'invoices_prevent_issued_update' AND NOT tgisinternal)` }],
        execute: [{ description: 'create it', sql: `CREATE TRIGGER invoices_prevent_issued_update BEFORE UPDATE ON public.invoices FOR EACH ROW EXECUTE FUNCTION prevent_issued_invoice_mutation()` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'invoices_prevent_issued_update' AND NOT tgisinternal)` }],
      }),
      rawSql({
        id: "trigger invoices_prevent_issued_delete",
        label: "Create trigger invoices_prevent_issued_delete",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'invoices_prevent_issued_delete' AND NOT tgisinternal)` }],
        execute: [{ description: 'create it', sql: `CREATE TRIGGER invoices_prevent_issued_delete BEFORE DELETE ON public.invoices FOR EACH ROW EXECUTE FUNCTION prevent_issued_invoice_mutation()` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'invoices_prevent_issued_delete' AND NOT tgisinternal)` }],
      }),
      rawSql({
        id: "trigger invoice_lines_prevent_mutation",
        label: "Create trigger invoice_lines_prevent_mutation",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'invoice_lines_prevent_mutation' AND NOT tgisinternal)` }],
        execute: [{ description: 'create it', sql: `CREATE TRIGGER invoice_lines_prevent_mutation BEFORE DELETE OR UPDATE ON public.invoice_lines FOR EACH ROW EXECUTE FUNCTION prevent_invoice_line_mutation()` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'invoice_lines_prevent_mutation' AND NOT tgisinternal)` }],
      }),
      rawSql({
        id: "trigger refunds_enforce_balance",
        label: "Create trigger refunds_enforce_balance",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'refunds_enforce_balance' AND NOT tgisinternal)` }],
        execute: [{ description: 'create it', sql: `CREATE TRIGGER refunds_enforce_balance BEFORE INSERT OR UPDATE OF payment_transaction_id, status, amount_minor, currency, provider_amount_minor, provider_currency ON public.refunds FOR EACH ROW EXECUTE FUNCTION enforce_refund_balance()` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'refunds_enforce_balance' AND NOT tgisinternal)` }],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
