<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("product_helpers.php");


$decodedToken = verifyUserToken();
// checkRole($decodedToken, ["super_admin", "admin", "user"]);
checkRole($decodedToken, ["super_admin", "admin"]);

$data = productReadJson();
$id = productRequestId($data, "BR");
$salonId = productSalonId($decodedToken);

productRequireFields($data, ["brand_name", "status"]);
productValidateStatus($data['status']);

$brandName = productEscape($conn, $data['brand_name']);
$status = productEscape($conn, $data['status']);

$existing = mysqli_query($conn, "SELECT id FROM product_brands WHERE id='$id'" . ($salonId !== null ? " AND salon_id='$salonId'" : ""));

if(mysqli_num_rows($existing) == 0){
    productResponse(404, [
        "status" => false,
        "message" => "Brand not found"
    ]);
}

$duplicate = mysqli_query($conn, "SELECT id FROM product_brands WHERE LOWER(brand_name)=LOWER('$brandName') AND id!='$id'" . ($salonId !== null ? " AND salon_id='$salonId'" : ""));

if(mysqli_num_rows($duplicate) > 0){
    productResponse(409, [
        "status" => false,
        "message" => "Brand already exists"
    ]);
}

$query = "UPDATE product_brands SET
          brand_name='$brandName',
          status='$status'
          WHERE id='$id'" . ($salonId !== null ? " AND salon_id='$salonId'" : "");

if(mysqli_query($conn, $query)){
    productResponse(200, [
        "status" => true,
        "message" => "Updated",
        "real_id" => $id,
        "brand_id" => productCode("BR", $id)
    ]);
}

productResponse(500, [
    "status" => false,
    "message" => "Update failed"
]);

?>
