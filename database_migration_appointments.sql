-- Appointment booking UI/services upgrade.
-- Runtime code also creates these structures automatically when possible.
CREATE TABLE IF NOT EXISTS appointment_services (
  id INT AUTO_INCREMENT PRIMARY KEY,
  appointment_id INT NOT NULL,
  service_id INT NULL,
  service_name VARCHAR(255) NOT NULL,
  staff_id INT NULL,
  price DECIMAL(12,2) NOT NULL DEFAULT 0,
  duration_minutes INT NOT NULL DEFAULT 30,
  gst_percent DECIMAL(5,2) NOT NULL DEFAULT 0,
  line_total DECIMAL(12,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_appointment_id (appointment_id),
  INDEX idx_staff_id (staff_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

ALTER TABLE appointments ADD COLUMN internal_note TEXT NULL AFTER booking_note;
