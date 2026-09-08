<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$data = invReadJson();
$id = invRequestId($data);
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

$branchId = invBranchId($decodedToken, $conn, $salonId, $data['branch_id'] ?? null);
$branchClause = $branchId !== null ? " AND (branch_id='$branchId' OR branch_id IS NULL)" : "";
$check = mysqli_query($conn, "SELECT id FROM expenses WHERE id='$id' AND salon_id='$salonId'" . $branchClause . " LIMIT 1");
if(!$check || mysqli_num_rows($check) === 0){
    invResponse(404, ["status" => false, "message" => "Expense not found"]);
}

$sql = "UPDATE expenses SET
    title='$title',
    category_definition_id='$categoryId',
    amount='$amount',
    expense_date='$expenseDate',
    payment_method=" . ($paymentMethod !== '' ? "'$paymentMethod'" : "NULL") . ",
    vendor_id=" . ($vendorId ? "'$vendorId'" : "NULL") . ",
    branch_id=" . ($branchId ? "'$branchId'" : "NULL") . ",
    description=" . ($description !== '' ? "'$description'" : "NULL") . ",
    note=" . ($note !== '' ? "'$note'" : "NULL") . "
    WHERE id='$id' AND salon_id='$salonId'";

if(!mysqli_query($conn, $sql)){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

invResponse(200, ["status" => true, "message" => "Expense updated"]);

?>
