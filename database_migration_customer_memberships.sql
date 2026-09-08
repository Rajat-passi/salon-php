-- Membership prepaid-wallet schema.
-- The application also self-heals these changes on InfinityFree/shared hosting.
CREATE TABLE IF NOT EXISTS customer_memberships (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  salon_id INT UNSIGNED NOT NULL,
  customer_id INT UNSIGNED NOT NULL,
  membership_id INT UNSIGNED NOT NULL,
  membership_name VARCHAR(150) NOT NULL,
  weekday_discount DECIMAL(6,2) NOT NULL DEFAULT 0,
  weekend_discount DECIMAL(6,2) NOT NULL DEFAULT 0,
  duration_days INT NOT NULL DEFAULT 0,
  amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  balance_amount DECIMAL(12,2) NULL DEFAULT NULL,
  used_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  max_discount DECIMAL(12,2) NOT NULL DEFAULT 0,
  min_bill_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  interval_days INT NOT NULL DEFAULT 0,
  discount_type VARCHAR(50) NOT NULL DEFAULT 'Percentage',
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  initial_points DECIMAL(12,2) NOT NULL DEFAULT 0,
  points_balance DECIMAL(12,2) NOT NULL DEFAULT 0,
  last_used_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id), KEY idx_customer_memberships_customer (customer_id), KEY idx_customer_memberships_salon (salon_id), KEY idx_customer_memberships_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS membership_transactions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  salon_id INT UNSIGNED NOT NULL,
  customer_membership_id INT UNSIGNED NOT NULL,
  customer_id INT UNSIGNED NOT NULL,
  job_cart_id INT UNSIGNED NULL,
  invoice_id INT UNSIGNED NULL,
  transaction_type VARCHAR(30) NOT NULL DEFAULT 'DEBIT',
  amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  balance_before DECIMAL(12,2) NOT NULL DEFAULT 0,
  balance_after DECIMAL(12,2) NOT NULL DEFAULT 0,
  note VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_membership_tx_customer (customer_id),
  KEY idx_membership_tx_membership (customer_membership_id),
  KEY idx_membership_tx_job (job_cart_id),
  KEY idx_membership_tx_invoice (invoice_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- If your database already has customer_memberships, run these only when the
-- columns do not exist yet:
-- ALTER TABLE customer_memberships ADD COLUMN balance_amount DECIMAL(12,2) NULL DEFAULT NULL;
-- ALTER TABLE customer_memberships ADD COLUMN used_amount DECIMAL(12,2) NOT NULL DEFAULT 0;
-- UPDATE customer_memberships SET balance_amount=amount WHERE balance_amount IS NULL;
-- ALTER TABLE invoices ADD COLUMN membership_used_amount DECIMAL(12,2) NOT NULL DEFAULT 0;
