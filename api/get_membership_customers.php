<?php
header("Content-Type: application/json");
include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("membership_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin","admin","user","staff"]);

$salonId = membership_salon_id($decodedToken, $_GET);
membership_ensure_table($conn);
membership_ensure_customer_table($conn);

if($salonId <= 0){
    http_response_code(400);
    echo json_encode(["status"=>false,"message"=>"Salon not selected"]);
    exit;
}

$sql = "SELECT
            c.id AS customer_id,
            c.name AS customer_name,
            c.phone AS customer_phone,
            c.email AS customer_email,
            c.branch_id,
            cm.id AS customer_membership_id,
            cm.membership_id,
            cm.membership_name,
            cm.amount AS membership_amount,
            cm.balance_amount,
            cm.used_amount,
            cm.started_at,
            cm.expires_at,
            cm.status AS membership_status,
            cm.weekday_discount,
            cm.weekend_discount,
            cm.discount_type,
            cm.initial_points,
            cm.points_balance,
            br.name AS branch_name
        FROM customer_memberships cm
        INNER JOIN customers c ON c.id = cm.customer_id AND c.salon_id = cm.salon_id
        LEFT JOIN branches br ON br.id = c.branch_id
        LEFT JOIN memberships m ON m.id = cm.membership_id AND m.salon_id = cm.salon_id
        WHERE cm.salon_id = '".(int)$salonId."'
          AND cm.status = 'ACTIVE'
          AND (cm.expires_at IS NULL OR cm.expires_at >= NOW())
          AND COALESCE(m.status,1) = 1
        ORDER BY c.name ASC, cm.id DESC";

$result = mysqli_query($conn, $sql);
if(!$result){
    http_response_code(500);
    echo json_encode(["status"=>false,"message"=>mysqli_error($conn)]);
    exit;
}

$rows = [];
$seen = [];
while($row = mysqli_fetch_assoc($result)){
    // A customer should have only one active membership. Keep the newest one
    // if older data contains duplicate ACTIVE rows.
    $cid = (int)$row['customer_id'];
    if(isset($seen[$cid])) continue;
    $seen[$cid] = true;
    $row['customer_id'] = $cid;
    $row['customer_membership_id'] = (int)$row['customer_membership_id'];
    $row['membership_id'] = (int)$row['membership_id'];
    $row['membership_amount'] = (float)$row['membership_amount'];
    $row['balance_amount'] = (float)$row['balance_amount'];
    $row['used_amount'] = (float)$row['used_amount'];
    $row['initial_points'] = (float)$row['initial_points'];
    $row['points_balance'] = (float)$row['points_balance'];
    $rows[] = $row;
}

echo json_encode([
    "status" => true,
    "count" => count($rows),
    "data" => $rows
]);
?>
