<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);

$sql = "SELECT ec.*,
        (SELECT COUNT(*) FROM expenses e WHERE e.category_definition_id = ec.id) AS expense_count
        FROM expense_categories ec
        WHERE 1=1";

if($salonId !== null){
    $sql .= " AND ec.salon_id='$salonId'";
}

if(isset($_GET['status']) && $_GET['status'] !== ''){
    $statusVal = ($_GET['status'] === '1' || $_GET['status'] === 'active') ? '1' : '0';
    $sql .= " AND ec.status='$statusVal'";
}

if(isset($_GET['search']) && $_GET['search'] !== ''){
    $searchEsc = invEscape($conn, $_GET['search']);
    $sql .= " AND ec.name LIKE '%$searchEsc%'";
}

$sql .= " ORDER BY ec.id DESC";

$result = mysqli_query($conn, $sql);

if(!$result){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

$data = [];
while($row = mysqli_fetch_assoc($result)){
    $row['real_id'] = (int)$row['id'];
    $row['id'] = invCode("EC", $row['real_id']);
    $data[] = $row;
}

echo json_encode(["status" => true, "data" => $data]);

?>
