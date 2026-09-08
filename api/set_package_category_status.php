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
$status = (isset($data['status']) && (string)$data['status'] !== '0' && strtolower((string)$data['status']) !== 'inactive' && strtolower((string)$data['status']) !== 'false') ? 1 : 0;
$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);

$scopeSql = "SELECT id FROM package_categories WHERE id='$id'";
if($salonId !== null){
    $scopeSql .= " AND salon_id='" . (int)$salonId . "'";
}
$scopeResult = mysqli_query($conn, $scopeSql);
if(!$scopeResult || mysqli_num_rows($scopeResult) < 1){
    invResponse(404, ["status" => false, "message" => "Package category not found or does not belong to the selected salon"]);
}

$sql = "UPDATE package_categories SET status='$status' WHERE id='$id'";
if($salonId !== null){
    $sql .= " AND salon_id='" . (int)$salonId . "'";
}

if(!mysqli_query($conn, $sql)){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

invResponse(200, ["status" => true, "message" => $status ? "Package category activated" : "Package category deactivated"]);

?>
