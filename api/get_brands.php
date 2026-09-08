<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("product_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$brandName = $_GET['brand_name'] ?? '';
$status = $_GET['status'] ?? '';

// $sql = "SELECT * FROM product_brands WHERE 1=1";

// ------------------------------------------------------
$role = $decodedToken['data']['role'];
$salon_id = $decodedToken['data']['salon_id'];

// $sql = "SELECT * FROM product_brands
//         WHERE salon_id='$salon_id'";

if($role=="super_admin" && empty($salon_id)){


    $sql = "SELECT * FROM product_brands";


}
else{


    $sql = "SELECT * FROM product_brands
            WHERE salon_id='$salon_id'";


}

// if($role=="super_admin"){

//     $sql = "SELECT * FROM product_brands
//             WHERE salon_id='$salon_id'";

// }else{

//     $sql = "SELECT * FROM product_brands
//             WHERE salon_id='$salon_id'";
// }
// ------------------------------------------------------

productAppendLikeFilter($sql, $conn, "brand_name", $brandName);
productAppendLikeFilter($sql, $conn, "status", $status);

$sql .= " ORDER BY id DESC";

$result = mysqli_query($conn, $sql);

if(!$result){
    productResponse(500, [
        "status" => false,
        "message" => "Query failed"
    ]);
}

$brands = [];

while($row = mysqli_fetch_assoc($result)){
    $brands[] = productBrandRow($row);
}

echo json_encode($brands);

?>
