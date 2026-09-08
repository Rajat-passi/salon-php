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

$sql = "SELECT jc.*, (SELECT COUNT(*) FROM job_cart_services WHERE job_cart_id=jc.id) AS service_count
        FROM job_carts jc WHERE jc.id='$id'";
$branchId = invBranchId($decodedToken, $conn, $salonId, $data['branch_id'] ?? null);
if($salonId !== null) $sql .= " AND jc.salon_id='$salonId'";
if($branchId !== null) $sql .= " AND jc.branch_id='$branchId'";
$result = mysqli_query($conn, $sql);
if(!$result || mysqli_num_rows($result) === 0){
    invResponse(404, ["status" => false, "message" => "Job cart not found"]);
}
$cart = mysqli_fetch_assoc($result);

if($cart['status'] !== 'ACTIVE'){
    invResponse(409, ["status" => false, "message" => "Only active job carts can be confirmed"]);
}
if((int)$cart['service_count'] === 0){
    invResponse(400, ["status" => false, "message" => "Add at least one service before confirming"]);
}

mysqli_query($conn, "UPDATE job_carts SET status='COMPLETED', end_time=NOW() WHERE id='$id'");

echo json_encode(["status" => true, "message" => "Job cart confirmed"]);

?>
