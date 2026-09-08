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

$categoryCheck = mysqli_query($conn, "SELECT id FROM expense_categories WHERE id='$id' AND salon_id='$salonId' LIMIT 1");
if(!$categoryCheck || mysqli_num_rows($categoryCheck) === 0){
    invResponse(404, ["status" => false, "message" => "Expense category not found"]);
}

$check = mysqli_query($conn, "SELECT COUNT(*) AS c FROM expenses WHERE category_definition_id='$id'");
$row = mysqli_fetch_assoc($check);

if($row && (int)$row['c'] > 0){
    invResponse(400, [
        "status" => false,
        "message" => "Cannot delete - this category is used by " . $row['c'] . " expense(s). Deactivate it instead."
    ]);
}

if(!mysqli_query($conn, "DELETE FROM expense_categories WHERE id='$id' AND salon_id='$salonId'")){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

invResponse(200, ["status" => true, "message" => "Expense category deleted"]);

?>
