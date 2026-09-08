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

$existing = mysqli_query($conn, "SELECT id FROM stock_alerts WHERE id='$id' AND salon_id='$salonId' LIMIT 1");
if(!$existing || mysqli_num_rows($existing) === 0){
    invResponse(404, ["status" => false, "message" => "Stock alert not found"]);
}

if(mysqli_query($conn, "UPDATE stock_alerts SET status='RESOLVED', resolved_at=NOW() WHERE id='$id' AND salon_id='$salonId'")){
    invResponse(200, ["status" => true, "message" => "Stock alert resolved"]);
}

invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);

?>
