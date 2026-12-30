-- Money Management schema
-- Select the application database before running this script.

CREATE TABLE IF NOT EXISTS money_account_groups (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id VARCHAR(128) NOT NULL,
    name VARCHAR(100) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_money_group (user_id, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS money_accounts (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id VARCHAR(128) NOT NULL,
    record_id VARCHAR(80) NOT NULL,
    group_name VARCHAR(100) NOT NULL,
    name VARCHAR(120) NOT NULL,
    balance DECIMAL(14,2) NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    UNIQUE KEY uq_money_account (user_id, record_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS money_categories (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id VARCHAR(128) NOT NULL,
    type ENUM('income','expense') NOT NULL,
    name VARCHAR(120) NOT NULL,
    parent_name VARCHAR(120) NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_money_category (user_id, type, name, parent_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS money_transactions (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id VARCHAR(128) NOT NULL,
    record_id VARCHAR(80) NOT NULL,
    kind ENUM('income','expense','transfer') NOT NULL,
    amount DECIMAL(14,2) NOT NULL,
    category VARCHAR(160) NOT NULL,
    account_name VARCHAR(120) NOT NULL,
    to_account_name VARCHAR(120) NULL,
    note TEXT NULL,
    transaction_date DATE NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_money_transaction (user_id, record_id),
    KEY idx_money_date (user_id, transaction_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS money_debts (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id VARCHAR(128) NOT NULL,
    record_id VARCHAR(80) NOT NULL,
    kind ENUM('loan','lent') NOT NULL,
    name VARCHAR(160) NOT NULL,
    principal DECIMAL(14,2) NOT NULL,
    balance DECIMAL(14,2) NOT NULL,
    annual_rate DECIMAL(7,3) NOT NULL DEFAULT 0,
    rate_period ENUM('annual','monthly') NOT NULL DEFAULT 'annual',
    opened_on DATE NULL,
    tenure_months INT UNSIGNED NOT NULL DEFAULT 1,
    payment_mode ENUM('emi','interest') NOT NULL DEFAULT 'emi',
    paid_total DECIMAL(14,2) NOT NULL DEFAULT 0,
    monthly_payment DECIMAL(14,2) NULL,
    total_interest DECIMAL(14,2) NULL,
    total_repayment DECIMAL(14,2) NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_money_debt (user_id, record_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS money_debt_payments (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id VARCHAR(128) NOT NULL,
    record_id VARCHAR(80) NOT NULL,
    debt_record_id VARCHAR(80) NOT NULL,
    amount DECIMAL(14,2) NOT NULL,
    interest_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
    principal_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
    paid_at DATETIME NOT NULL,
    payment_type ENUM('emi','interest','principal') NOT NULL DEFAULT 'emi',
    account_applied TINYINT(1) NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    UNIQUE KEY uq_money_payment (user_id, record_id),
    KEY idx_money_payment (user_id, debt_record_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS money_ledger_migrations (
    user_id VARCHAR(128) NOT NULL,
    migrated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
