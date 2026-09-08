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

$name = invEscape($conn, $data['name'] ?? '');

if($name === ''){
    invResponse(400, ["status" => false, "message" => "Category name is required"]);
}

$check = mysqli_query($conn, "SELECT id FROM expense_categories WHERE id='$id' AND salon_id='$salonId' LIMIT 1");
if(!$check || mysqli_num_rows($check) === 0){
    invResponse(404, ["status" => false, "message" => "Expense category not found"]);
}

$sql = "UPDATE expense_categories SET name='$name' WHERE id='$id' AND salon_id='$salonId'";

if(!mysqli_query($conn, $sql)){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

invResponse(200, ["status" => true, "message" => "Expense category updated"]);

?>
