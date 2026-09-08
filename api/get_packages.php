<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);

$sql = "SELECT p.*, c.name AS customer_name, c.phone AS customer_phone
        FROM customer_packages p
        LEFT JOIN customers c ON c.id = p.customer_id
        WHERE 1=1";

if($salonId !== null){
    $sql .= " AND p.salon_id='$salonId'";
}

if(!empty($_GET['status'])){
    $status = invEscape($conn, $_GET['status']);
    $sql .= " AND p.status='$status'";
}

if(!empty($_GET['search'])){
    $search = invEscape($conn, $_GET['search']);
    $sql .= " AND (p.package_code LIKE '%$search%' OR p.package_name LIKE '%$search%' OR c.name LIKE '%$search%' OR c.phone LIKE '%$search%')";
}

$sql .= " ORDER BY p.created_at DESC, p.id DESC";

$result = mysqli_query($conn, $sql);
if(!$result){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

$data = [];
while($row = mysqli_fetch_assoc($result)){
    $row['real_id'] = (int)$row['id'];
    $svcResult = mysqli_query($conn, "SELECT * FROM customer_package_services WHERE customer_package_id='{$row['id']}'");
    $services = [];
    while($svc = mysqli_fetch_assoc($svcResult)){
        $services[] = $svc;
    }
    $row['services'] = $services;
    $data[] = $row;
}

echo json_encode(["status" => true, "data" => $data]);

?>
