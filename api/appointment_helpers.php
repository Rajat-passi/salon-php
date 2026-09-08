<?php

function apptCode($id){
    return "APT-" . str_pad((int)$id, 5, "0", STR_PAD_LEFT);
}

// Returns true if the given staff member already has another appointment
// (not cancelled/no-show) that overlaps [$startTime, $endTime).
// $excludeId lets an update check ignore the appointment being edited.
function apptHasConflict($conn, $staffId, $startTime, $endTime, $excludeId = null){
    $staffId = (int)$staffId;
    if(!$staffId) return false;

    $startTime = mysqli_real_escape_string($conn, $startTime);
    $endTime = mysqli_real_escape_string($conn, $endTime);

    $sql = "SELECT id FROM appointments
            WHERE staff_id='$staffId'
            AND status NOT IN ('CANCELLED', 'NO_SHOW')
            AND start_time < '$endTime'
            AND end_time > '$startTime'";

    if($excludeId){
        $sql .= " AND id != '" . (int)$excludeId . "'";
    }

    $sql .= " LIMIT 1";

    $result = mysqli_query($conn, $sql);
    return $result && mysqli_num_rows($result) > 0;
}



// Appointment services were added after the original single-service appointment
// model. Keep the old columns for compatibility, but store every booked service
// as its own immutable snapshot row so the booking UI can support multiple services.
function apptEnsureServicesTable($conn){
    mysqli_query($conn, "CREATE TABLE IF NOT EXISTS appointment_services (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}

function apptEnsureColumn($conn, $table, $column, $definition){
    $table = preg_replace('/[^a-zA-Z0-9_]/', '', $table);
    $column = preg_replace('/[^a-zA-Z0-9_]/', '', $column);
    $check = mysqli_query($conn, "SHOW COLUMNS FROM `$table` LIKE '$column'");
    if($check && mysqli_num_rows($check) === 0){
        mysqli_query($conn, "ALTER TABLE `$table` ADD COLUMN `$column` $definition");
    }
}

function apptEnsureColumns($conn){
    apptEnsureColumn($conn, 'appointments', 'internal_note', "TEXT NULL AFTER booking_note");
}

