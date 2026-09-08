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
    invResponse(409, ["status" => false, "message" => "Only active job carts can be cancelled"]);
}

mysqli_query($conn, "UPDATE job_carts SET status='CANCELLED' WHERE id='$id'");

echo json_encode(["status" => true, "message" => "Job cart cancelled"]);

?>
