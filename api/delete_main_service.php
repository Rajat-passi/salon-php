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

// Only delete a main service that actually belongs to this salon - without
// this check, any authenticated admin could delete another salon's data
// just by guessing/incrementing IDs.
$check = mysqli_query($conn, "SELECT id FROM main_services WHERE id='$id' AND salon_id='$salonId' LIMIT 1");
if(!$check || mysqli_num_rows($check) === 0){
    invResponse(404, ["status" => false, "message" => "Main service not found"]);
}

$inUse = mysqli_query($conn, "SELECT id FROM services WHERE main_service_id='$id' LIMIT 1");
if($inUse && mysqli_num_rows($inUse) > 0){
    invResponse(409, ["status" => false, "message" => "Cannot delete - services are still linked to this main service"]);
}

if(mysqli_query($conn, "DELETE FROM main_services WHERE id='$id' AND salon_id='$salonId'")){
    echo json_encode(["status" => true, "message" => "Main service deleted"]);
    exit;
}

invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);

?>
