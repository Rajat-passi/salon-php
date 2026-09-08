<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");
include("support_ticket_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin"]);

$data = invReadJson();
$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
$id = invRequestId($data);
$newStatus = $data['status'] ?? '';

$check = mysqli_query($conn, "SELECT status FROM support_tickets WHERE id='$id'" . ($salonId !== null ? " AND salon_id='$salonId'" : ""));
if(!$check || mysqli_num_rows($check) === 0){
    invResponse(404, ["status" => false, "message" => "Ticket not found"]);
}
$current = mysqli_fetch_assoc($check)['status'];

$transitions = supportTicketTransitions();
$allowedNext = $transitions[$current] ?? [];

if(!in_array($newStatus, $allowedNext, true)){
    invResponse(409, ["status" => false, "message" => "Cannot move from " . $current . " to " . $newStatus]);
}

$resolutionNotes = invEscape($conn, trim($data['resolution_notes'] ?? ''));
$newStatusEsc = invEscape($conn, $newStatus);

$sql = "UPDATE support_tickets SET status='$newStatusEsc'";
if($resolutionNotes !== ''){
    $sql .= ", resolution_notes='$resolutionNotes'";
}
$sql .= " WHERE id='$id'";

mysqli_query($conn, $sql);

echo json_encode(["status" => true, "message" => "Ticket status updated"]);

?>
