-- Run once on databases created before payment_type was added.
ALTER TABLE money_debt_payments
    ADD COLUMN payment_type ENUM('emi','interest','principal') NOT NULL DEFAULT 'emi' AFTER paid_at;
