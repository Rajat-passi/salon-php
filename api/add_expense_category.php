<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin"]);

$data = invReadJson();

$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
invRequireSalonId($salonId);

$name = invEscape($conn, $data['name'] ?? '');

if($name === ''){
    invResponse(400, ["status" => false, "message" => "Category name is required"]);
}

$sql = "INSERT INTO expense_categories (salon_id, name, status) VALUES ('$salonId', '$name', 1)";

if(!mysqli_query($conn, $sql)){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

invResponse(200, ["status" => true, "message" => "Expense category added", "id" => mysqli_insert_id($conn)]);

?>
