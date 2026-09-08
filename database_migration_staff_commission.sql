-- STAFF COMMISSION FEATURE
-- This migration is safe to run repeatedly on MySQL/MariaDB versions commonly used by shared hosting.

SET @db := DATABASE();

SET @sql := IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='staff' AND COLUMN_NAME='commission_percent')=0,
 'ALTER TABLE `staff` ADD COLUMN `commission_percent` DECIMAL(5,2) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='retail_sale_items' AND COLUMN_NAME='staff_id')=0,
 'ALTER TABLE `retail_sale_items` ADD COLUMN `staff_id` INT NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='retail_sale_items' AND COLUMN_NAME='commission_percent')=0,
 'ALTER TABLE `retail_sale_items` ADD COLUMN `commission_percent` DECIMAL(5,2) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='retail_sale_items' AND COLUMN_NAME='commission_amount')=0,
 'ALTER TABLE `retail_sale_items` ADD COLUMN `commission_amount` DECIMAL(12,2) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='invoice_items' AND COLUMN_NAME='staff_id')=0,
 'ALTER TABLE `invoice_items` ADD COLUMN `staff_id` INT NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='invoice_items' AND COLUMN_NAME='commission_percent')=0,
 'ALTER TABLE `invoice_items` ADD COLUMN `commission_percent` DECIMAL(5,2) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='invoice_items' AND COLUMN_NAME='commission_amount')=0,
 'ALTER TABLE `invoice_items` ADD COLUMN `commission_amount` DECIMAL(12,2) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='staff_salaries' AND COLUMN_NAME='commission_earnings')=0,
 'ALTER TABLE `staff_salaries` ADD COLUMN `commission_earnings` DECIMAL(12,2) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

CREATE TABLE IF NOT EXISTS `staff_commissions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `salon_id` INT NOT NULL,
  `staff_id` INT NOT NULL,
  `source_type` VARCHAR(20) NOT NULL,
  `source_id` INT NOT NULL,
  `source_item_id` INT NOT NULL,
  `sale_date` DATE NOT NULL,
  `base_amount` DECIMAL(12,2) NOT NULL DEFAULT 0,
  `commission_percent` DECIMAL(5,2) NOT NULL DEFAULT 0,
  `commission_amount` DECIMAL(12,2) NOT NULL DEFAULT 0,
  `status` ENUM('PENDING','PAID','CANCELLED') NOT NULL DEFAULT 'PENDING',
  `salary_id` INT NULL,
  `paid_at` DATETIME NULL,
  `created_by` INT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_staff_commission_source` (`source_type`,`source_item_id`),
  KEY `idx_staff_commission_staff_date` (`staff_id`,`sale_date`),
  KEY `idx_staff_commission_salon_date` (`salon_id`,`sale_date`),
  KEY `idx_staff_commission_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET @sql := IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='job_cart_services' AND COLUMN_NAME='commission_percent')=0,
 'ALTER TABLE `job_cart_services` ADD COLUMN `commission_percent` DECIMAL(5,2) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
