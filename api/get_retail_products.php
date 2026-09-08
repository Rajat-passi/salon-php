<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("product_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin","admin","user","staff"]);

$role = $decodedToken['data']['role'] ?? '';
$salon_id = $decodedToken['data']['salon_id'] ?? null;

// SUPER ADMIN LOGIN WITHOUT SALON SELECT
if($role=="super_admin" && empty($salon_id)){

    $sql = "SELECT * FROM retail_products WHERE 1=1";

}
// AFTER SUPER ADMIN SELECT SALON / EVERYONE ELSE
else{

    $salonIdEsc = productEscape($conn, $salon_id);
    $sql = "SELECT * FROM retail_products WHERE salon_id='$salonIdEsc'";

}

productAppendLikeFilter($sql, $conn, "product_name", $_GET['product_name'] ?? '');
productAppendLikeFilter($sql, $conn, "status", $_GET['status'] ?? '');

$sql .= " ORDER BY id DESC";

$result = mysqli_query($conn, $sql);

$rows = [];

while($row = mysqli_fetch_assoc($result)){

    $row['real_id'] = (int)$row['id'];

    $code = "RP" . str_pad($row['id'], 4, "0", STR_PAD_LEFT);

    $row['id'] = $code;
    $row['product_id'] = $code;

    $rows[] = $row;
}

echo json_encode($rows);

?>