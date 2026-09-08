<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin"]);

$data = invReadJson();
$id = invRequestId($data);

$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
invRequireSalonId($salonId);

if(!array_key_exists('status', $data)){
    invResponse(400, ["status" => false, "message" => "status is required"]);
}

$status = $data['status'] ? 1 : 0;

$existing = mysqli_query($conn, "SELECT id FROM products WHERE id='$id' AND salon_id='$salonId' LIMIT 1");
if(!$existing || mysqli_num_rows($existing) === 0){
    invResponse(404, ["status" => false, "message" => "Product not found"]);
}

if(mysqli_query($conn, "UPDATE products SET status='$status' WHERE id='$id' AND salon_id='$salonId'")){
    invResponse(200, ["status" => true, "message" => $status ? "Product activated" : "Product deactivated"]);
}

invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);

?>
