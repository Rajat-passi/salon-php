<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("product_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin"]);

$data = productReadJson();
$id = productRequestId($data, "BR");
$salonId = productSalonId($decodedToken);

$existing = mysqli_query($conn, "SELECT id FROM product_brands WHERE id='$id'" . ($salonId !== null ? " AND salon_id='$salonId'" : ""));

if(mysqli_num_rows($existing) == 0){
    productResponse(404, [
        "status" => false,
        "message" => "Brand not found"
    ]);
}

$query = "DELETE FROM product_brands WHERE id='$id'" . ($salonId !== null ? " AND salon_id='$salonId'" : "");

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
