<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("product_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user"]);

$data = productReadJson();
productRequireFields($data, ["product_name", "product_category", "status", "quantity", "price"]);
productValidateStatus($data['status']);
productValidateNumber($data['quantity'], "Quantity");
productValidateNumber($data['price'], "Price");

$productName = productEscape($conn, $data['product_name']);
$productCategory = productEscape($conn, $data['product_category']);
$status = productEscape($conn, $data['status']);
$quantity = productEscape($conn, $data['quantity']);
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

/* 1. FIRST INSERT */
$query = "INSERT INTO retail_products
(product_name, product_category, status, quantity, price, salon_id)
VALUES
('$productName','$productCategory','$status','$quantity','$price',"
. ($salonIdEsc !== null ? "'$salonIdEsc'" : "NULL") . ")";

if(mysqli_query($conn, $query)){

    /* 2. GET LAST ID AFTER INSERT */
    $last_id = mysqli_insert_id($conn);

    /* 3. GENERATE PRODUCT ID */
    $product_id = productCode("RP", $last_id);

    /* 4. UPDATE ROW */
    mysqli_query($conn, "UPDATE retail_products SET product_id='$product_id' WHERE id=$last_id");

    productResponse(201, [
        "status" => true,
        "message" => "Retail Product Added",
        "real_id" => $last_id,
        "product_id" => $product_id
    ]);

}

productResponse(500, [
    "status" => false,
    "message" => "Failed to add retail product"
]);

?>
