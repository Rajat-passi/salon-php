<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);

// The branches.status column's exact convention (string 'active'/'inactive'
// vs TINYINT 1/0) isn't confirmed anywhere in this codebase - no
// add_branch.php exists and no CREATE TABLE branches was found in any
// migration file. Checking both forms here is cheap and avoids silently
// returning zero branches (and therefore breaking branch selection
// entirely) if the real schema turns out to use the other convention.
if($salonId === null){
    // Global super_admin scope: show every active branch from every salon.
    // Include salon_name so identical branch names remain distinguishable.
    $sql = "SELECT b.*, s.salon_name AS salon_name
            FROM branches b
            LEFT JOIN salons s ON s.id = b.salon_id
            WHERE (b.status='active' OR b.status='1' OR b.status=1)
            ORDER BY b.salon_id ASC, b.id DESC";
}else{
    $sql = "SELECT b.*, s.salon_name AS salon_name
            FROM branches b
            LEFT JOIN salons s ON s.id = b.salon_id
            WHERE b.salon_id='$salonId'
              AND (b.status='active' OR b.status='1' OR b.status=1)
            ORDER BY b.id DESC";
}

$result = mysqli_query($conn, $sql);

if(!$result){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

$data = [];

while($row = mysqli_fetch_assoc($result)){
    $row['real_id'] = (int)$row['id'];
    $data[] = $row;
}

echo json_encode([
    "status" => true,
    "data" => $data
]);

?>
