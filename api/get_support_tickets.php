<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);
$role = $decodedToken['data']['role'] ?? '';
$userId = (int)($decodedToken['data']['user_id'] ?? 0);

$sql = "SELECT st.*, u.username AS raised_by_name
        FROM support_tickets st
        LEFT JOIN users u ON u.id = st.raised_by_user_id
        WHERE 1=1";

if($salonId !== null){
    $sql .= " AND st.salon_id='$salonId'";
}

// Non-admins only see tickets they raised themselves.
if(!in_array($role, ["super_admin", "admin"], true)){
    $sql .= " AND st.raised_by_user_id='$userId'";
}

if(!empty($_GET['status'])){
    $statusEsc = invEscape($conn, $_GET['status']);
    $sql .= " AND st.status='$statusEsc'";
}

$sql .= " ORDER BY st.id DESC";

$result = mysqli_query($conn, $sql);

if(!$result){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

$data = [];
while($row = mysqli_fetch_assoc($result)){
    $row['real_id'] = (int)$row['id'];
    $data[] = $row;
}

echo json_encode(["status" => true, "data" => $data]);

?>
