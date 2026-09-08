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

// Only delete a service that actually belongs to this salon.
$check = mysqli_query($conn, "SELECT id FROM services WHERE id='$id' AND salon_id='$salonId' LIMIT 1");
if(!$check || mysqli_num_rows($check) === 0){
    invResponse(404, ["status" => false, "message" => "Service not found"]);
}

if(mysqli_query($conn, "DELETE FROM services WHERE id='$id' AND salon_id='$salonId'")){
    echo json_encode(["status" => true, "message" => "Service deleted"]);
    exit;
}

invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);

?>
