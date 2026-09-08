<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");
include("appointment_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$data = invReadJson();
$id = invRequestId($data);
$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
invRequireSalonId($salonId);

$branchId = invBranchId($decodedToken, $conn, $salonId, $data['branch_id'] ?? null);

$checkSql = "SELECT * FROM appointments WHERE id='$id' AND salon_id='$salonId'";
if($branchId !== null){
    $checkSql .= " AND branch_id='$branchId'";
}
$check = mysqli_query($conn, $checkSql . " LIMIT 1");
if(!$check || mysqli_num_rows($check) === 0){
    invResponse(404, ["status" => false, "message" => "Appointment not found"]);
}
$appointment = mysqli_fetch_assoc($check);

if(in_array($appointment['status'], ['COMPLETED', 'CANCELLED'], true)){
    invResponse(409, ["status" => false, "message" => "A " . strtolower($appointment['status']) . " appointment cannot be edited"]);
}

$startTime = invEscape($conn, $data['start_time'] ?? $appointment['start_time']);
$staffId = array_key_exists('staff_id', $data) ? (!empty($data['staff_id']) ? (int)$data['staff_id'] : null) : $appointment['staff_id'];
$bookingNote = invEscape($conn, $data['booking_note'] ?? $appointment['booking_note']);
$duration = (int)$appointment['duration_minutes'];

if($startTime === '' || !strtotime($startTime)){
    invResponse(400, ["status" => false, "message" => "A valid date and time is required"]);
}

if($staffId){
    $staffCheck = mysqli_query($conn, "SELECT id FROM staff WHERE id='$staffId' AND salon_id='$salonId' AND status='Active' LIMIT 1");
    if(!$staffCheck || mysqli_num_rows($staffCheck) === 0){
        invResponse(400, ["status" => false, "message" => "Invalid or unavailable staff"]);
    }
}

$endTime = date('Y-m-d H:i:s', strtotime($startTime) + ($duration * 60));

if($staffId && apptHasConflict($conn, $staffId, $startTime, $endTime, $id)){
    invResponse(409, ["status" => false, "message" => "This staff member already has an appointment that overlaps this time slot"]);
}

$staffValue = $staffId ? "'$staffId'" : "NULL";

mysqli_query($conn, "
    UPDATE appointments
    SET start_time='$startTime', end_time='$endTime', staff_id=$staffValue, booking_note='$bookingNote'
    WHERE id='$id' AND salon_id='$salonId'
");

echo json_encode(["status" => true, "message" => "Appointment updated"]);

?>
