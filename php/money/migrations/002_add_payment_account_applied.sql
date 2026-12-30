-- Run once on databases created before account_applied was added.
ALTER TABLE money_debt_payments
    ADD COLUMN account_applied TINYINT(1) NOT NULL DEFAULT 0 AFTER paid_at;
