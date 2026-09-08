<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("product_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin"]);

$data = productReadJson();
$id = productRequestId($data, "PP");

$role = $decodedToken['data']['role'] ?? '';
$salon_id = $decodedToken['data']['salon_id'] ?? null;

if($role === "super_admin"){
    $existing = mysqli_query($conn, "SELECT id FROM purchase_products WHERE id='$id'");
    $query = "DELETE FROM purchase_products WHERE id='$id'";
} else {
    $salonIdEsc = productEscape($conn, $salon_id);
    $existing = mysqli_query($conn, "SELECT id FROM purchase_products WHERE id='$id' AND salon_id='$salonIdEsc'");
    $query = "DELETE FROM purchase_products WHERE id='$id' AND salon_id='$salonIdEsc'";
}

if(mysqli_num_rows($existing) == 0){
    productResponse(404, [
        "status" => false,
        "message" => "Purchase product not found"
    ]);
}

if(mysqli_query($conn, $query)){
    productResponse(200, [
        "status" => true,
        "message" => "Deleted"
    ]);
}

productResponse(500, [
    "status" => false,
    "message" => "Delete failed"
]);

?>
