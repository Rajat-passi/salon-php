<?php

header("Content-Type: application/json");

require_once("../config/database.php");
require_once("../middleware/verify_token.php");
require_once("../middleware/authorize.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin"]);

$input = json_decode(file_get_contents("php://input"), true);
$branchId = (int)($input['branch_id'] ?? 0);
$name = trim((string)($input['name'] ?? ''));

if($branchId <= 0){
    http_response_code(400);
    echo json_encode(["status" => false, "message" => "Valid branch_id is required"]);
    exit;
}

if($name === ''){
    http_response_code(400);
    echo json_encode(["status" => false, "message" => "Branch name is required"]);
    exit;
}

if(mb_strlen($name) < 2 || mb_strlen($name) > 100){
    http_response_code(400);
    echo json_encode(["status" => false, "message" => "Branch name must be between 2 and 100 characters"]);
    exit;
}

if(!preg_match('/^[\p{L}\p{N}][\p{L}\p{N} .,&()#\-\'\']*$/u', $name)){
    http_response_code(400);
    echo json_encode(["status" => false, "message" => "Branch name contains invalid characters"]);
    exit;
}

$role = $decodedToken['data']['role'] ?? '';
$tokenSalonId = $decodedToken['data']['salon_id'] ?? null;

// Admins are restricted to their own salon. Super admins are global and
// may edit a branch from any salon; for them the branch itself determines
// the salon scope instead of a stale users.salon_id value.
if($role === 'super_admin'){
    $branchStmt = mysqli_prepare($conn, "SELECT id, name, status, salon_id FROM branches WHERE id = ? LIMIT 1");
}else{
    $salonId = !empty($tokenSalonId) ? (int)$tokenSalonId : null;
    if(!$salonId){
        http_response_code(400);
        echo json_encode(["status" => false, "message" => "No salon selected for this account"]);
        exit;
    }
    $branchStmt = mysqli_prepare($conn, "SELECT id, name, status, salon_id FROM branches WHERE id = ? AND salon_id = ? LIMIT 1");
}
if(!$branchStmt){
    http_response_code(500);
    echo json_encode(["status" => false, "message" => "Database error"]);
    exit;
}
if($role === 'super_admin'){
    mysqli_stmt_bind_param($branchStmt, "i", $branchId);
}else{
    mysqli_stmt_bind_param($branchStmt, "ii", $branchId, $salonId);
}
mysqli_stmt_execute($branchStmt);
$branchResult = mysqli_stmt_get_result($branchStmt);
$branch = $branchResult ? mysqli_fetch_assoc($branchResult) : null;
mysqli_stmt_close($branchStmt);

if(!$branch){
    http_response_code(404);
    echo json_encode(["status" => false, "message" => "Branch not found for this salon"]);
    exit;
}

if($role === 'super_admin'){
    $salonId = (int)$branch['salon_id'];
    if($salonId <= 0){
        http_response_code(500);
        echo json_encode(["status" => false, "message" => "Branch has no valid salon"]);
        exit;
    }
}

$statusValue = strtolower((string)$branch['status']);
if(!in_array($statusValue, ['active', '1'], true)){
    http_response_code(400);
    echo json_encode(["status" => false, "message" => "This branch is not active"]);
    exit;
}

// Do not allow two active branches in the same salon to have the same name.
$checkStmt = mysqli_prepare($conn, "SELECT id, name FROM branches WHERE salon_id = ? AND id <> ? AND LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1");
if(!$checkStmt){
    http_response_code(500);
    echo json_encode(["status" => false, "message" => "Database error"]);
    exit;
}
mysqli_stmt_bind_param($checkStmt, "iis", $salonId, $branchId, $name);
mysqli_stmt_execute($checkStmt);
$checkResult = mysqli_stmt_get_result($checkStmt);
$existingBranch = $checkResult ? mysqli_fetch_assoc($checkResult) : null;
mysqli_stmt_close($checkStmt);

if($existingBranch){
    http_response_code(409);
    echo json_encode([
        "status" => false,
        "message" => "A branch with this name already exists",
        "data" => ["id" => (int)$existingBranch['id'], "name" => $existingBranch['name']]
    ]);
    exit;
}

$updateStmt = mysqli_prepare($conn, "UPDATE branches SET name = ?, updated_at = NOW() WHERE id = ? AND salon_id = ?");
if(!$updateStmt){
    http_response_code(500);
    echo json_encode(["status" => false, "message" => "Could not prepare branch update"]);
    exit;
}
mysqli_stmt_bind_param($updateStmt, "sii", $name, $branchId, $salonId);
$updated = mysqli_stmt_execute($updateStmt);
$dbError = mysqli_stmt_error($updateStmt);
mysqli_stmt_close($updateStmt);

if(!$updated){
    http_response_code(500);
    echo json_encode(["status" => false, "message" => $dbError ?: "Could not update branch"]);
    exit;
}

echo json_encode([
    "status" => true,
    "message" => "Branch updated successfully",
    "data" => [
        "id" => $branchId,
        "name" => $name,
        "salon_id" => $salonId,
        "status" => $branch['status']
    ]
]);

?>
