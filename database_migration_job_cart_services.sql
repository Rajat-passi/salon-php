-- Run this in phpMyAdmin (or your DB client) against the live database
-- BEFORE deploying the new Create Job Cart page. It adds per-line
-- quantity, staff assignment, GST%, and package-linkage to job cart
-- service rows, matching the new row-based "Add Services" table.
--
-- Safe to run once. MySQL doesn't support "ADD COLUMN IF NOT EXISTS" on
-- older versions - if you re-run this and get a "duplicate column" error,
-- it just means it already ran successfully before.

ALTER TABLE `job_cart_services`
    ADD COLUMN `qty` INT NOT NULL DEFAULT 1,
    ADD COLUMN `staff_id` INT NULL,
    ADD COLUMN `gst_percent` DECIMAL(5,2) NOT NULL DEFAULT 0,
    ADD COLUMN `commission_percent` DECIMAL(5,2) NOT NULL DEFAULT 0,
    ADD COLUMN `package_id` INT NULL;

-- Also make sure invoice line items can carry the same GST% split out
-- (quantity/unit_price/line_total already exist on invoice_items).
ALTER TABLE `invoice_items`
    ADD COLUMN `gst_percent` DECIMAL(5,2) NOT NULL DEFAULT 0;
