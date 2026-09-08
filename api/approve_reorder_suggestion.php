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

$existing = mysqli_query($conn, "SELECT * FROM reorder_suggestions WHERE id='$id' AND salon_id='$salonId' LIMIT 1");
if(!$existing || mysqli_num_rows($existing) === 0){
    invResponse(404, ["status" => false, "message" => "Reorder suggestion not found"]);
}
$suggestion = mysqli_fetch_assoc($existing);

if($suggestion['status'] !== "PENDING"){
    invResponse(400, ["status" => false, "message" => "Only pending suggestions can be approved"]);
}

if(mysqli_query($conn, "UPDATE reorder_suggestions SET status='APPROVED' WHERE id='$id'")){
    invResponse(200, ["status" => true, "message" => "Reorder suggestion approved"]);
}

invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);

?>
