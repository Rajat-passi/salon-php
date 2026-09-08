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

$role = $decodedToken['data']['role'] ?? '';
$salon_id = $decodedToken['data']['salon_id'] ?? null;

if($role === "super_admin"){
    $existing = mysqli_query($conn, "SELECT id FROM products WHERE id='$id'");
    $query = "DELETE FROM products WHERE id='$id'";
} else {
    $salonIdEsc = invEscape($conn, $salon_id);
    $existing = mysqli_query($conn, "SELECT id FROM products WHERE id='$id' AND salon_id='$salonIdEsc'");
    $query = "DELETE FROM products WHERE id='$id' AND salon_id='$salonIdEsc'";
}

if(!$existing || mysqli_num_rows($existing) === 0){
    invResponse(404, ["status" => false, "message" => "Product not found"]);
}

if(mysqli_query($conn, $query)){
    invResponse(200, ["status" => true, "message" => "Product deleted successfully"]);
}

// Foreign key constraint violation (product referenced by a purchase/sale line item).
if(mysqli_errno($conn) === 1451){
    invResponse(409, ["status" => false, "message" => "Product is already used in a purchase or sale and cannot be deleted"]);
}

invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);

?>
