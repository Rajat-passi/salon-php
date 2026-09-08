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

$name = invEscape($conn, trim($data['service_name'] ?? ''));
$status = invEscape($conn, $data['status'] ?? 'Active');

if($name === ''){
    invResponse(400, ["status" => false, "message" => "Service name is required"]);
}

$check = mysqli_query($conn, "SELECT id FROM main_services WHERE id='$id' AND salon_id='$salonId' LIMIT 1");
if(!$check || mysqli_num_rows($check) === 0){
    invResponse(404, ["status" => false, "message" => "Main service not found"]);
}

$dup = mysqli_query($conn, "SELECT id FROM main_services WHERE service_name='$name' AND salon_id='$salonId' AND id != '$id' LIMIT 1");
if($dup && mysqli_num_rows($dup) > 0){
    invResponse(409, ["status" => false, "message" => "Main service already exists"]);
}

if(mysqli_query($conn, "UPDATE main_services SET service_name='$name', status='$status' WHERE id='$id' AND salon_id='$salonId'")){
    echo json_encode(["status" => true, "message" => "Main service updated"]);
    exit;
}

invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);

?>
