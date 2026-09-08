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
$id = (int)($_GET['id'] ?? 0);

if($id <= 0){
    invResponse(400, ["status" => false, "message" => "Valid ID is required"]);
}

$sql = "SELECT t.*, b.name AS branch_name, u.username AS raised_by_name
        FROM support_tickets t
        LEFT JOIN branches b ON b.id = t.branch_id
        LEFT JOIN users u ON u.id = t.raised_by_user_id
        WHERE t.id='$id'";
if($salonId !== null){
    $sql .= " AND t.salon_id='$salonId'";
}
$result = mysqli_query($conn, $sql);
if(!$result || mysqli_num_rows($result) === 0){
    invResponse(404, ["status" => false, "message" => "Ticket not found"]);
}
$ticket = mysqli_fetch_assoc($result);

if(!in_array($role, ["super_admin", "admin"], true) && (int)$ticket['raised_by_user_id'] !== $userId){
    invResponse(403, ["status" => false, "message" => "You can only view your own tickets"]);
}

$isAdmin = in_array($role, ["super_admin", "admin"], true);
$msgSql = "SELECT * FROM support_ticket_messages WHERE ticket_id='$id'" . (!$isAdmin ? " AND is_internal_note=0" : "") . " ORDER BY created_at ASC";
$msgResult = mysqli_query($conn, $msgSql);
$messages = [];
while($row = mysqli_fetch_assoc($msgResult)){
    $messages[] = $row;
}
$ticket['messages'] = $messages;
$ticket['real_id'] = (int)$ticket['id'];

echo json_encode(["status" => true, "data" => $ticket]);

?>
