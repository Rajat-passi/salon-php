<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("product_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user"]);

$data = productReadJson();
$id = productRequestId($data, "RP");

productRequireFields($data, ["product_name", "product_category", "status", "quantity", "price"]);
productValidateStatus($data['status']);
productValidateNumber($data['quantity'], "Quantity");
productValidateNumber($data['price'], "Price");

$productName = productEscape($conn, $data['product_name']);
$productCategory = productEscape($conn, $data['product_category']);
$status = productEscape($conn, $data['status']);
$quantity = productEscape($conn, $data['quantity']);
$price = productEscape($conn, $data['price']);

$role = $decodedToken['data']['role'] ?? '';
$salon_id = $decodedToken['data']['salon_id'] ?? null;

if($role === "super_admin"){
    $existing = mysqli_query($conn, "SELECT id FROM retail_products WHERE id='$id'");
} else {
    $salonIdEsc = productEscape($conn, $salon_id);
    $existing = mysqli_query($conn, "SELECT id FROM retail_products WHERE id='$id' AND salon_id='$salonIdEsc'");
}

if(mysqli_num_rows($existing) == 0){
    productResponse(404, [
        "status" => false,
        "message" => "Retail product not found"
    ]);
}

$query = "UPDATE retail_products SET
product_name='$productName',
product_category='$productCategory',
status='$status',
quantity='$quantity',
price='$price'
WHERE id='$id'";

if(mysqli_query($conn, $query)){
    productResponse(200, [
        "status" => true,
        "message" => "Updated",
        "real_id" => $id,
        "product_id" => productCode("RP", $id)
    ]);
}

productResponse(500, [
    "status" => false,
    "message" => "Update failed"
]);

?>
