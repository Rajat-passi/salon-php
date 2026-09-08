<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);

$sql = "SELECT inv.*, jc.job_cart_code, sa.salon_name AS salon_name
        FROM invoices inv
        LEFT JOIN job_carts jc ON jc.id = inv.job_cart_id
        LEFT JOIN salons sa ON sa.id = inv.salon_id
        WHERE 1=1";

if($salonId !== null){
    $sql .= " AND inv.salon_id='$salonId'";
}

if(!empty($_GET['status'])){
    $status = invEscape($conn, $_GET['status']);
    $sql .= " AND inv.payment_status='$status'";
}

if(!empty($_GET['search'])){
    $search = invEscape($conn, $_GET['search']);
    $sql .= " AND (inv.customer_name LIKE '%$search%' OR inv.customer_phone LIKE '%$search%' OR jc.job_cart_code LIKE '%$search%' OR inv.id LIKE '%$search%')";
}

$sql .= " ORDER BY inv.created_at DESC, inv.id DESC";

$result = mysqli_query($conn, $sql);
if(!$result){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

$data = [];
while($row = mysqli_fetch_assoc($result)){
    $row['real_id'] = (int)$row['id'];
    if(empty($row['invoice_code'])){
        $row['invoice_code'] = invInvoiceCode($row['salon_name'], $row['invoice_date'] ?? null);
    }
    $data[] = $row;
}

echo json_encode(["status" => true, "data" => $data]);

?>
