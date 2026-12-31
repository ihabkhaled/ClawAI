import { readBaselineSql } from '../../../../infrastructure/database/prisma/__tests__/support/baseline-sql.helper';

describe('invoice immutability triggers', () => {
  it('enforces immutable issued invoices and lines in PostgreSQL', async () => {
    const sql = await readBaselineSql();

    expect(sql).toContain('CREATE TABLE "public"."invoice_deliveries"');
    expect(sql).toContain('prevent_issued_invoice_mutation');
    expect(sql).toContain('prevent_invoice_line_mutation');
    expect(sql).toContain('BEFORE DELETE OR UPDATE ON public.invoice_lines');
    expect(sql).toContain('BEFORE DELETE ON public.invoices');
    expect(sql).toContain('BEFORE UPDATE ON public.invoices');
  });
});
