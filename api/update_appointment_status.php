<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$data = invReadJson();
$id = invRequestId($data);
$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
invRequireSalonId($salonId);

$allowedStatuses = ["SCHEDULED", "CONFIRMED", "CHECKED_IN", "COMPLETED", "CANCELLED", "NO_SHOW"];
$status = $data['status'] ?? '';

if(!in_array($status, $allowedStatuses, true)){
    invResponse(400, ["status" => false, "message" => "Invalid status"]);
}

$branchId = invBranchId($decodedToken, $conn, $salonId, $data['branch_id'] ?? null);

$checkSql = "SELECT status FROM appointments WHERE id='$id' AND salon_id='$salonId'";
if($branchId !== null){
    $checkSql .= " AND branch_id='$branchId'";
}
$check = mysqli_query($conn, $checkSql . " LIMIT 1");
if(!$check || mysqli_num_rows($check) === 0){
    invResponse(404, ["status" => false, "message" => "Appointment not found"]);
}
$current = mysqli_fetch_assoc($check);

if(in_array($current['status'], ['COMPLETED', 'CANCELLED'], true)){
    invResponse(409, ["status" => false, "message" => "A " . strtolower($current['status']) . " appointment cannot be changed"]);
}

mysqli_query($conn, "UPDATE appointments SET status='$status' WHERE id='$id' AND salon_id='$salonId'");

echo json_encode(["status" => true, "message" => "Appointment status updated"]);

?>
