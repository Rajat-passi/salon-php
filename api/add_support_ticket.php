<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");
include("support_ticket_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$data = invReadJson();

$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
invRequireSalonId($salonId);

// "title" is the field name used by the full Support Tickets page; "subject"
// is kept as a fallback so the Dashboard's quick "Raise support ticket"
// prompt (which only asks for a short subject) keeps working unchanged.
$title = invEscape($conn, trim($data['title'] ?? $data['subject'] ?? ''));
$description = invEscape($conn, trim($data['description'] ?? ''));
$category = invEscape($conn, $data['category'] ?? 'OTHER');
$priority = invEscape($conn, $data['priority'] ?? 'MEDIUM');
$userId = (int)($decodedToken['data']['user_id'] ?? 0);

if($title === ''){
    invResponse(400, ["status" => false, "message" => "Title is required"]);
}

$allowedCategories = ["LOGIN_ISSUE", "CUSTOMER_MODULE", "APPOINTMENT_MODULE", "STAFF_MODULE", "SERVICE_MODULE", "BILLING_INVOICE", "PAYMENT_MODULE", "REPORTS", "PERFORMANCE", "BUG", "OTHER"];
$allowedPriorities = ["LOW", "MEDIUM", "HIGH", "URGENT"];
if(!in_array($category, $allowedCategories, true)) $category = "OTHER";
if(!in_array($priority, $allowedPriorities, true)) $priority = "MEDIUM";

$reporterName = invEscape($conn, $data['reporter_name'] ?? ($decodedToken['data']['username'] ?? ''));
$reporterEmail = invEscape($conn, $data['reporter_email'] ?? ($decodedToken['data']['email'] ?? ''));

$sql = "INSERT INTO support_tickets
        (ticket_code, salon_id, raised_by_user_id, reporter_name, reporter_email, subject, title, description, category, priority, status, source)
        VALUES
        ('', '$salonId', " . ($userId ? "'$userId'" : "NULL") . ", '$reporterName', '$reporterEmail', '$title', '$title', " . ($description !== '' ? "'$description'" : "''") . ", '$category', '$priority', 'OPEN', 'DASHBOARD')";

if(!mysqli_query($conn, $sql)){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

$ticketId = mysqli_insert_id($conn);
$code = supportTicketCode($ticketId);
mysqli_query($conn, "UPDATE support_tickets SET ticket_code='$code' WHERE id='$ticketId'");

invResponse(200, ["status" => true, "message" => "Support ticket raised (" . $code . ")", "id" => $ticketId, "ticket_code" => $code]);

?>
