<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");
include("job_cart_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$data = invReadJson();
$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
$jobCartId = invRequestId($data, ["job_cart_id"]);
$serviceId = (int)($data['service_id'] ?? 0);
$lineStaffId = !empty($data['staff_id']) ? (int)$data['staff_id'] : null;
$lineCommissionPercent = 0.0;
$qty = max(1, (int)($data['qty'] ?? 1));
$gst = max(0, (float)($data['gst_percent'] ?? 0));

if(!$serviceId){
    invResponse(400, ["status" => false, "message" => "Service is required"]);
}

$cartSql = "SELECT * FROM job_carts WHERE id='$jobCartId'";
$branchId = invBranchId($decodedToken, $conn, $salonId, $data['branch_id'] ?? null);
if($salonId !== null) $cartSql .= " AND salon_id='$salonId'";
if($branchId !== null) $cartSql .= " AND branch_id='$branchId'";
$cartResult = mysqli_query($conn, $cartSql);
if(!$cartResult || mysqli_num_rows($cartResult) === 0){
    invResponse(404, ["status" => false, "message" => "Job cart not found"]);
}
$cart = mysqli_fetch_assoc($cartResult);

if($cart['status'] !== 'ACTIVE'){
    invResponse(409, ["status" => false, "message" => "Only active job carts can be edited"]);
}

$dup = mysqli_query($conn, "SELECT id FROM job_cart_services WHERE job_cart_id='$jobCartId' AND service_id='$serviceId' LIMIT 1");
if($dup && mysqli_num_rows($dup) > 0){
    invResponse(409, ["status" => false, "message" => "Service is already in the job cart"]);
}

$serviceResult = mysqli_query($conn, "SELECT id, service_name, price, duration FROM services WHERE id='$serviceId' AND status='active' LIMIT 1");
if(!$serviceResult || mysqli_num_rows($serviceResult) === 0){
    invResponse(400, ["status" => false, "message" => "Service is unavailable"]);
}
$service = mysqli_fetch_assoc($serviceResult);
$name = invEscape($conn, $service['service_name']);
$price = (float)$service['price'];
$duration = invEscape($conn, $service['duration']);

if($lineStaffId){
    $staffValidCheck = mysqli_query($conn, "SELECT id, commission_percent FROM staff WHERE id='$lineStaffId' AND salon_id='$salonId' AND status='Active' LIMIT 1");
    if(!$staffValidCheck || mysqli_num_rows($staffValidCheck) === 0){ $lineStaffId = null; } else { $stRow=mysqli_fetch_assoc($staffValidCheck); $lineCommissionPercent=min(100,max(0,(float)($stRow['commission_percent']??0))); }
}
$lineStaffValue = $lineStaffId ? "'$lineStaffId'" : "NULL";

$inserted = mysqli_query($conn, "
    INSERT INTO job_cart_services (job_cart_id, service_id, service_name, price, duration, qty, staff_id, gst_percent, commission_percent)
    VALUES ('$jobCartId', '$serviceId', '$name', '$price', '$duration', '$qty', $lineStaffValue, '$gst', '$lineCommissionPercent')
");
if(!$inserted){
    // Falls back gracefully if database_migration_job_cart_services.sql
    // hasn't been run yet on this database.
    mysqli_query($conn, "
        INSERT INTO job_cart_services (job_cart_id, service_id, service_name, price, duration)
        VALUES ('$jobCartId', '$serviceId', '$name', '$price', '$duration')
    ");
}

jcRecalculate($conn, $jobCartId);

echo json_encode(["status" => true, "message" => "Service added"]);

?>
