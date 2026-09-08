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

$mainId = (int)($data['main_service_id'] ?? 0);
$name = invEscape($conn, trim($data['service_name'] ?? ''));
$price = (float)($data['price'] ?? 0);
$duration = invEscape($conn, $data['duration'] ?? '');
$gstPercent = max(0, (float)($data['gst_percent'] ?? 0));

if($name === ''){
    invResponse(400, ["status" => false, "message" => "Service name is required"]);
}
if($price < 0){
    invResponse(400, ["status" => false, "message" => "Price cannot be negative"]);
}

$check = mysqli_query($conn, "SELECT id FROM services WHERE id='$id' AND salon_id='$salonId' LIMIT 1");
if(!$check || mysqli_num_rows($check) === 0){
    invResponse(404, ["status" => false, "message" => "Service not found"]);
}

if($mainId){
    $mainCheck = mysqli_query($conn, "SELECT id FROM main_services WHERE id='$mainId' AND salon_id='$salonId' LIMIT 1");
    if(!$mainCheck || mysqli_num_rows($mainCheck) === 0){
        invResponse(400, ["status" => false, "message" => "Invalid main service"]);
    }
}

$dup = mysqli_query($conn, "SELECT id FROM services WHERE main_service_id='$mainId' AND service_name='$name' AND salon_id='$salonId' AND id != '$id' LIMIT 1");
if($dup && mysqli_num_rows($dup) > 0){
    invResponse(409, ["status" => false, "message" => "Service already exists for this main service"]);
}

$sql = "UPDATE services SET main_service_id='$mainId', service_name='$name', price='$price', duration='$duration', gst_percent='$gstPercent' WHERE id='$id' AND salon_id='$salonId'";

if(mysqli_query($conn, $sql)){
    echo json_encode(["status" => true, "message" => "Service updated"]);
    exit;
}

invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);

?>
