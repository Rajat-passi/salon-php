-- Run this in phpMyAdmin against your existing database.

CREATE TABLE IF NOT EXISTS `expense_categories` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `salon_id` INT NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `status` TINYINT(1) NOT NULL DEFAULT 1,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY `idx_expense_categories_salon` (`salon_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `expenses` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `salon_id` INT NOT NULL,
    `branch_id` INT NULL,
    `vendor_id` INT NULL,
    `category_definition_id` INT NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `amount` DECIMAL(12,2) NOT NULL DEFAULT 0,
    `expense_date` DATE NOT NULL,
    `payment_method` VARCHAR(30) NULL,
    `description` TEXT NULL,
    `note` TEXT NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY `idx_expenses_salon` (`salon_id`),
    KEY `idx_expenses_category` (`category_definition_id`),
    KEY `idx_expenses_branch` (`branch_id`),
    KEY `idx_expenses_vendor` (`vendor_id`),
    KEY `idx_expenses_date` (`expense_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
