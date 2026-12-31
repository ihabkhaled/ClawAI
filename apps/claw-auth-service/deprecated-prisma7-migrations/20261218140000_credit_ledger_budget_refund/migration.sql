-- ADR-311: the unused part of a bought Deep research budget is returned under its own ledger kind, so the wallet
-- history says what happened instead of "refunded after a provider failure". Existing rows keep their kind and meaning.
ALTER TYPE "CreditLedgerKind" ADD VALUE IF NOT EXISTS 'BUDGET_REFUND';
