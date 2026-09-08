-- Run this in phpMyAdmin against your existing database.

CREATE TABLE IF NOT EXISTS `invoices` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `salon_id` INT NOT NULL,
    `job_cart_id` INT NOT NULL,
    `customer_name` VARCHAR(150) NULL,
    `customer_phone` VARCHAR(30) NULL,
    `invoice_date` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `subtotal_amount` DECIMAL(12,2) NOT NULL DEFAULT 0,
    `discount_amount` DECIMAL(12,2) NOT NULL DEFAULT 0,
    `tax_amount` DECIMAL(12,2) NOT NULL DEFAULT 0,
    `total_amount` DECIMAL(12,2) NOT NULL DEFAULT 0,
    `paid_amount` DECIMAL(12,2) NOT NULL DEFAULT 0,
    `balance_amount` DECIMAL(12,2) NOT NULL DEFAULT 0,
    `payment_status` VARCHAR(20) NOT NULL DEFAULT 'UNPAID',
    `billing_note` TEXT NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY `uniq_invoice_job_cart` (`job_cart_id`),
    KEY `idx_invoices_salon` (`salon_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `invoice_items` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `invoice_id` INT NOT NULL,
    `service_name` VARCHAR(200) NOT NULL,
    `unit_price` DECIMAL(12,2) NOT NULL DEFAULT 0,
    `quantity` INT NOT NULL DEFAULT 1,
    `line_total` DECIMAL(12,2) NOT NULL DEFAULT 0,
    KEY `idx_invoice_items_invoice` (`invoice_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
