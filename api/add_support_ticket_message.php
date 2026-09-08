<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$data = invReadJson();
$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
$role = $decodedToken['data']['role'] ?? '';
$userId = (int)($decodedToken['data']['user_id'] ?? 0);
$ticketId = invRequestId($data, ["ticket_id", "id"]);

$check = mysqli_query($conn, "SELECT * FROM support_tickets WHERE id='$ticketId'" . ($salonId !== null ? " AND salon_id='$salonId'" : ""));
if(!$check || mysqli_num_rows($check) === 0){
    invResponse(404, ["status" => false, "message" => "Ticket not found"]);
}
$ticket = mysqli_fetch_assoc($check);

$isAdmin = in_array($role, ["super_admin", "admin"], true);
if(!$isAdmin && (int)$ticket['raised_by_user_id'] !== $userId){
    invResponse(403, ["status" => false, "message" => "You can only reply to your own tickets"]);
}

$message = invEscape($conn, trim($data['message'] ?? ''));
if($message === ''){
    invResponse(400, ["status" => false, "message" => "Message is required"]);
}

// Only an admin/super_admin can mark a message as an internal note.
$isInternal = ($isAdmin && !empty($data['is_internal_note'])) ? 1 : 0;
$senderName = invEscape($conn, $decodedToken['data']['username'] ?? '');
$userIdValue = $userId ? "'$userId'" : "NULL";

mysqli_query($conn, "
    INSERT INTO support_ticket_messages (ticket_id, sender_id, sender_name, message, is_internal_note)
    VALUES ('$ticketId', $userIdValue, '$senderName', '$message', '$isInternal')
");

mysqli_query($conn, "UPDATE support_tickets SET updated_at=NOW() WHERE id='$ticketId'");

echo json_encode(["status" => true, "message" => "Message added"]);

?>
