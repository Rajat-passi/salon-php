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

$branchId = invBranchId($decodedToken, $conn, $salonId, $data['branch_id'] ?? null);
$branchClause = $branchId !== null ? " AND (branch_id='$branchId' OR branch_id IS NULL)" : "";
$check = mysqli_query($conn, "SELECT id FROM expenses WHERE id='$id' AND salon_id='$salonId'" . $branchClause . " LIMIT 1");
if(!$check || mysqli_num_rows($check) === 0){
    invResponse(404, ["status" => false, "message" => "Expense not found"]);
}

if(!mysqli_query($conn, "DELETE FROM expenses WHERE id='$id' AND salon_id='$salonId'" . $branchClause)){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

invResponse(200, ["status" => true, "message" => "Expense deleted"]);

?>
