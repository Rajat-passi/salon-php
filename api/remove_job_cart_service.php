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
$itemId = (int)($data['item_id'] ?? 0);

if(!$itemId){
    invResponse(400, ["status" => false, "message" => "Item ID is required"]);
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

$itemResult = mysqli_query($conn, "SELECT id FROM job_cart_services WHERE id='$itemId' AND job_cart_id='$jobCartId' LIMIT 1");
if(!$itemResult || mysqli_num_rows($itemResult) === 0){
    invResponse(404, ["status" => false, "message" => "Job cart item not found"]);
}

mysqli_query($conn, "DELETE FROM job_cart_services WHERE id='$itemId'");

jcRecalculate($conn, $jobCartId);

echo json_encode(["status" => true, "message" => "Service removed"]);

?>
