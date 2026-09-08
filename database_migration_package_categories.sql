-- Run this in phpMyAdmin against your existing database.

CREATE TABLE IF NOT EXISTS `package_categories` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `salon_id` INT NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `status` TINYINT(1) NOT NULL DEFAULT 1,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY `idx_package_categories_salon` (`salon_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
