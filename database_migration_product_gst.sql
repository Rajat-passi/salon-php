-- Product GST migration
-- New products are stored with a fixed 18% GST rate.
-- Safe to run on installations where the column does not already exist.

SET @db_name = DATABASE();
SET @column_exists = (
    SELECT COUNT(*)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = @db_name
      AND TABLE_NAME = 'products'
      AND COLUMN_NAME = 'gst_percent'
);

SET @sql = IF(
    @column_exists = 0,
    'ALTER TABLE products ADD COLUMN gst_percent DECIMAL(5,2) NOT NULL DEFAULT 18.00 AFTER selling_price',
    'SELECT 1'
);

PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
