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
productRequireFields($data, ["brand_name", "status"]);
productValidateStatus($data['status']);

$brandName = productEscape($conn, $data['brand_name']);
$status = productEscape($conn, $data['status']);

// ----------------------------------------
$salon_id = $decodedToken['data']['salon_id'];
// ----------------------------------------

// $check = mysqli_query($conn, "SELECT id FROM product_brands WHERE LOWER(brand_name)=LOWER('$brandName')");

// -------------------------------------
$check = mysqli_query(
    $conn,
    "SELECT id FROM product_brands 
     WHERE LOWER(brand_name)=LOWER('$brandName')
     AND salon_id='$salon_id'"
);
// -------------------------------------

if(mysqli_num_rows($check) > 0){
    productResponse(409, [
        "status" => false,
        "message" => "Brand already exists"
    ]);
}
// --------------------------------------------
$query = "INSERT INTO product_brands
(
 brand_name,
 status,
 salon_id
)

VALUES 
(
'$brandName',
'$status',
'$salon_id'
)";
        

// $query = "INSERT INTO product_brands (brand_name, status)
//           VALUES ('$brandName', '$status')";

if(mysqli_query($conn, $query)){
    $id = mysqli_insert_id($conn);

    productResponse(201, [
        "status" => true,
        "message" => "Brand Added Successfully",
        "real_id" => $id,
        "brand_id" => productCode("BR", $id)
    ]);
}

productResponse(500, [
    "status" => false,
    "message" => "Failed to add brand"
]);

?>
