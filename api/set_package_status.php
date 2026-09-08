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

$status = !empty($data['status']) ? 'ACTIVE' : 'INACTIVE';

$check = mysqli_query($conn, "SELECT id FROM customer_packages WHERE id='$id' AND salon_id='$salonId' LIMIT 1");
if(!$check || mysqli_num_rows($check) === 0){
    invResponse(404, ["status" => false, "message" => "Package not found"]);
}

mysqli_query($conn, "UPDATE customer_packages SET status='$status' WHERE id='$id' AND salon_id='$salonId'");

echo json_encode(["status" => true, "message" => "Status updated"]);

?>
