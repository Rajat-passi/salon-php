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
invRequireSalonId($salonId);

$title = invEscape($conn, $data['title'] ?? '');
$categoryId = !empty($data['category_definition_id']) ? intval($data['category_definition_id']) : 0;
$amount = isset($data['amount']) ? floatval($data['amount']) : 0;
$expenseDate = invEscape($conn, $data['expense_date'] ?? '');
$paymentMethod = invEscape($conn, $data['payment_method'] ?? '');
$vendorId = !empty($data['vendor_id']) ? intval($data['vendor_id']) : null;
$branchId = !empty($data['branch_id']) ? intval($data['branch_id']) : null;
$description = invEscape($conn, $data['description'] ?? '');
$note = invEscape($conn, $data['note'] ?? '');

if($title === '' || $categoryId <= 0 || $amount <= 0 || $expenseDate === ''){
    invResponse(400, ["status" => false, "message" => "Name, category, amount and date are required"]);
}

$sql = "INSERT INTO expenses
(salon_id, branch_id, vendor_id, category_definition_id, title, amount, expense_date, payment_method, description, note)
VALUES
('$salonId', " .
    ($branchId ? "'$branchId'" : "NULL") . ", " .
    ($vendorId ? "'$vendorId'" : "NULL") . ", " .
    "'$categoryId', '$title', '$amount', '$expenseDate', " .
    ($paymentMethod !== '' ? "'$paymentMethod'" : "NULL") . ", " .
    ($description !== '' ? "'$description'" : "NULL") . ", " .
    ($note !== '' ? "'$note'" : "NULL") .
")";

if(!mysqli_query($conn, $sql)){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

invResponse(200, ["status" => true, "message" => "Expense added", "id" => mysqli_insert_id($conn)]);

?>
