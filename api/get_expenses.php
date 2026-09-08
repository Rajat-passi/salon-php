<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);
$branchId = invBranchId($decodedToken, $conn, $salonId, $_GET['branch_id'] ?? null);

$sql = "SELECT e.*, ec.name AS category_name, v.name AS vendor_name, br.name AS branch_name
        FROM expenses e
        LEFT JOIN expense_categories ec ON ec.id = e.category_definition_id
        LEFT JOIN vendors v ON v.id = e.vendor_id
        LEFT JOIN branches br ON br.id = e.branch_id
        WHERE 1=1";

if($salonId !== null){
    $sql .= " AND e.salon_id='$salonId'";
}

// Expenses can be salon-wide (branch_id NULL, e.g. marketing) or tied to a
// specific branch (e.g. that branch's electricity bill). A user locked to
// one branch should see their branch's expenses plus salon-wide ones, not
// another branch's.
if($branchId !== null){
    $sql .= " AND (e.branch_id='$branchId' OR e.branch_id IS NULL)";
}

if(!empty($_GET['category_definition_id'])){
    $categoryId = intval($_GET['category_definition_id']);
    $sql .= " AND e.category_definition_id='$categoryId'";
}

if(!empty($_GET['payment_method'])){
    $methodEsc = invEscape($conn, $_GET['payment_method']);
    $sql .= " AND e.payment_method='$methodEsc'";
}

if(!empty($_GET['from'])){
    $fromEsc = invEscape($conn, $_GET['from']);
    $sql .= " AND e.expense_date >= '$fromEsc'";
}

if(!empty($_GET['to'])){
    $toEsc = invEscape($conn, $_GET['to']);
    $sql .= " AND e.expense_date <= '$toEsc'";
}

if(isset($_GET['search']) && $_GET['search'] !== ''){
    $searchEsc = invEscape($conn, $_GET['search']);
    $sql .= " AND e.title LIKE '%$searchEsc%'";
}

$sql .= " ORDER BY e.expense_date DESC, e.id DESC";

$result = mysqli_query($conn, $sql);

if(!$result){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

$data = [];
$totalAmount = 0;
$monthAmount = 0;
$currentMonth = date("Y-m");

while($row = mysqli_fetch_assoc($result)){
    $row['real_id'] = (int)$row['id'];
    $row['expense_code'] = invCode("EX", $row['real_id']);
    $totalAmount += (float)$row['amount'];
    if(substr($row['expense_date'], 0, 7) === $currentMonth){
        $monthAmount += (float)$row['amount'];
    }
    $data[] = $row;
}

echo json_encode([
    "status" => true,
    "data" => $data,
    "summary" => [
        "total_amount" => $totalAmount,
        "month_amount" => $monthAmount
    ]
]);

?>
