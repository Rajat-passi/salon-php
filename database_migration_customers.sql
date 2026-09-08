-- Run this in phpMyAdmin against your existing database.
-- Safe to run even if columns already exist won't happen twice, but MySQL
-- doesn't support "ADD COLUMN IF NOT EXISTS" on older versions, so check
-- your customers table structure first if this errors saying column exists.

ALTER TABLE `customers`
    ADD COLUMN `email` VARCHAR(150) NULL AFTER `phone`,
    ADD COLUMN `branch_id` INT NULL AFTER `email`;
