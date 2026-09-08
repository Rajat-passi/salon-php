<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("product_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user"]);

$data = productReadJson();
productRequireFields($data, ["product_name", "product_category", "status", "quantity", "type", "price"]);
productValidateStatus($data['status']);
productValidateNumber($data['quantity'], "Quantity");
productValidateNumber($data['price'], "Price");

$productName = productEscape($conn, $data['product_name']);
$productCategory = productEscape($conn, $data['product_category']);
$status = productEscape($conn, $data['status']);
$quantity = productEscape($conn, $data['quantity']);
$type = productEscape($conn, $data['type']);
$price = productEscape($conn, $data['price']);

$salon_id = $decodedToken['data']['salon_id'] ?? null;
$role = $decodedToken['data']['role'] ?? '';

if($role !== "super_admin" && empty($salon_id)){
    productResponse(400, [
        "status" => false,
        "message" => "Salon ID is required"
    ]);
}

$salonIdEsc = $salon_id !== null ? productEscape($conn, $salon_id) : null;

/* 1. FIRST INSERT (product_id filled in right after, once we know the real id) */
$query = "INSERT INTO purchase_products
(product_name, product_category, status, quantity, type, price, salon_id)
VALUES
('$productName','$productCategory','$status','$quantity','$type','$price',"
. ($salonIdEsc !== null ? "'$salonIdEsc'" : "NULL") . ")";

if(mysqli_query($conn, $query)){

    $last_id = mysqli_insert_id($conn);
    $product_id = productCode("PP", $last_id);

    mysqli_query($conn, "UPDATE purchase_products SET product_id='$product_id' WHERE id=$last_id");

    productResponse(201, [
        "status" => true,
        "message" => "Purchase Product Added",
        "real_id" => $last_id,
        "product_id" => $product_id
    ]);
}

productResponse(500, [
    "status" => false,
    "message" => "Failed to add purchase product"
]);

?>
