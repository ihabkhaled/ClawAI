-- One new value on DeepResearchAdmissionBilling, alone in its own migration (PostgreSQL cannot use an enum value in
-- the transaction that adds it). Nothing writes it in this release: it lands one release before the first row that
-- uses it, so the release a failed deployment goes back to can already read such a row. For going back further:
-- scripts/rollback/20261230100200_restore_deep_research_wallet_billing.sql.
ALTER TYPE "DeepResearchAdmissionBilling" ADD VALUE IF NOT EXISTS 'WALLET';
