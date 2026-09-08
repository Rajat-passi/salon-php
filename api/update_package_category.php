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

$name = invEscape($conn, trim($data['name'] ?? ''));

if($name === ''){
    invResponse(400, ["status" => false, "message" => "Category name is required"]);
}

$sql = "UPDATE package_categories SET name='$name' WHERE id='$id'";
if($salonId !== null){
    $sql .= " AND salon_id='" . (int)$salonId . "'";
}

if(!mysqli_query($conn, $sql)){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}
if(mysqli_affected_rows($conn) < 1){
    invResponse(404, ["status" => false, "message" => "Package category not found or does not belong to the selected salon"]);
}

invResponse(200, ["status" => true, "message" => "Package category updated"]);

?>
