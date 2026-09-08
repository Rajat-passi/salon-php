<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$data = invReadJson();
$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
$id = invRequestId($data);

$sql = "SELECT * FROM job_carts WHERE id='$id'";
$branchId = invBranchId($decodedToken, $conn, $salonId, $data['branch_id'] ?? null);
if($salonId !== null) $sql .= " AND salon_id='$salonId'";
if($branchId !== null) $sql .= " AND branch_id='$branchId'";
$result = mysqli_query($conn, $sql);
if(!$result || mysqli_num_rows($result) === 0){
    invResponse(404, ["status" => false, "message" => "Job cart not found"]);
}
$cart = mysqli_fetch_assoc($result);

if($cart['status'] !== 'ACTIVE'){
    invResponse(409, ["status" => false, "message" => "Only active job carts can be edited"]);
}

$customerName = invEscape($conn, $data['customer_name'] ?? '');
$phone = invEscape($conn, $data['phone'] ?? '');
$startTime = invEscape($conn, $data['start_time'] ?? '');
$staffId = !empty($data['staff_id']) ? (int)$data['staff_id'] : null;
$bookingNote = invEscape($conn, $data['booking_note'] ?? '');

if($customerName === ''){
    invResponse(400, ["status" => false, "message" => "Customer name is required"]);
}
if($phone === ''){
    invResponse(400, ["status" => false, "message" => "Phone number is required"]);
}
if($startTime === '' || !strtotime($startTime)){
    invResponse(400, ["status" => false, "message" => "A valid date and time is required"]);
}

if($staffId){
    $staffCheck = mysqli_query($conn, "SELECT id FROM staff WHERE id='$staffId' AND salon_id='{$cart['salon_id']}' AND status='Active' LIMIT 1");
    if(!$staffCheck || mysqli_num_rows($staffCheck) === 0){
        invResponse(400, ["status" => false, "message" => "Invalid or unavailable staff"]);
    }
}

mysqli_query($conn, "UPDATE customers SET name='$customerName', phone='$phone' WHERE id='{$cart['customer_id']}'");

$staffValue = $staffId ? "'$staffId'" : "NULL";
mysqli_query($conn, "
    UPDATE job_carts
    SET start_time='$startTime', staff_id=$staffValue, booking_note='$bookingNote'
    WHERE id='$id'
");

echo json_encode(["status" => true, "message" => "Job cart updated"]);

?>
