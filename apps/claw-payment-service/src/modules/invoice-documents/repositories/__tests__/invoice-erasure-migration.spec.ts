import { readFile } from 'node:fs/promises';

describe('invoice erasure migration', () => {
  it('lets the trigger accept ONLY the erasure placeholder, inside the erasure transaction', async () => {
    const sql = await readFile(
      'prisma/migrations/20261212100000_allow_account_erasure_invoice_anonymisation/migration.sql',
      'utf8',
    );

    expect(sql).toContain("current_setting('claw.account_erasure', true)");
    expect(sql).toContain('NEW."user_id" LIKE \'erased:%\'');
  });

  it('still refuses every other issued fact, and still refuses a delete', async () => {
    const sql = await readFile(
      'prisma/migrations/20261212100000_allow_account_erasure_invoice_anonymisation/migration.sql',
      'utf8',
    );

    for (const column of [
      'number',
      'subscription_id',
      'currency',
      'subtotal_minor',
      'discount_minor',
      'tax_minor',
      'total_minor',
      'amount_paid_minor',
      'issued_at',
      'paid_at',
    ]) {
      expect(sql).toContain(`NEW."${column}" IS DISTINCT FROM OLD."${column}"`);
    }
    expect(sql).toContain('issued invoices cannot be deleted');
    expect(sql).not.toContain('CREATE TRIGGER');
  });
});
