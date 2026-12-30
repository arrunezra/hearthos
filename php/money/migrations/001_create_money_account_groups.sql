CREATE TABLE IF NOT EXISTS money_account_groups (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id VARCHAR(128) NOT NULL,
    name VARCHAR(100) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_money_group (user_id, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
