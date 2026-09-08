<?php

header("Content-Type: application/json");

require_once("../config/database.php");
require_once("../middleware/verify_token.php");
require_once("../middleware/authorize.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin"]);

$input = json_decode(file_get_contents("php://input"), true);
$name = trim((string)($input['name'] ?? ''));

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

// Keep branch names human-readable while allowing common names such as
// "Main Branch", "Branch-2", "Delhi (North)" and "Salon #1".
if(!preg_match('/^[\p{L}\p{N}][\p{L}\p{N} .,&()#\-\'\']*$/u', $name)){
    http_response_code(400);
    echo json_encode(["status" => false, "message" => "Branch name contains invalid characters"]);
    exit;
}

$role = $decodedToken['data']['role'] ?? '';
$tokenSalonId = $decodedToken['data']['salon_id'] ?? null;

// A normal admin is always restricted to their own salon. A super_admin may
// optionally provide a salon_id when their token does not contain one yet.
if($role === 'super_admin'){
    $salonId = !empty($input['salon_id'])
        ? (int)$input['salon_id']
        : (!empty($tokenSalonId) ? (int)$tokenSalonId : null);
}else{
    $salonId = !empty($tokenSalonId) ? (int)$tokenSalonId : null;
}

if(!$salonId){
    http_response_code(400);
    echo json_encode(["status" => false, "message" => "No salon selected for this account"]);
    exit;
}

// Verify that the requested salon exists before creating the branch.
$salonStmt = mysqli_prepare($conn, "SELECT id FROM salons WHERE id = ? LIMIT 1");
if(!$salonStmt){
    http_response_code(500);
    echo json_encode(["status" => false, "message" => "Database error"]);
    exit;
}
mysqli_stmt_bind_param($salonStmt, "i", $salonId);
mysqli_stmt_execute($salonStmt);
$salonResult = mysqli_stmt_get_result($salonStmt);
$salonExists = $salonResult && mysqli_num_rows($salonResult) > 0;
mysqli_stmt_close($salonStmt);

if(!$salonExists){
    http_response_code(404);
    echo json_encode(["status" => false, "message" => "Salon not found"]);
    exit;
}

// Prevent accidental duplicate branch names inside the same salon.
$checkStmt = mysqli_prepare($conn, "SELECT id, name FROM branches WHERE salon_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1");
if(!$checkStmt){
    http_response_code(500);
    echo json_encode(["status" => false, "message" => "Database error"]);
    exit;
}
mysqli_stmt_bind_param($checkStmt, "is", $salonId, $name);
mysqli_stmt_execute($checkStmt);
$checkResult = mysqli_stmt_get_result($checkStmt);
$existingBranch = $checkResult ? mysqli_fetch_assoc($checkResult) : null;
mysqli_stmt_close($checkStmt);

if($existingBranch){
    http_response_code(409);
    echo json_encode([
        "status" => false,
        "message" => "A branch with this name already exists",
        "data" => [
            "id" => (int)$existingBranch['id'],
            "name" => $existingBranch['name']
        ]
    ]);
    exit;
}

// This project already treats the active branch status as either the string
// 'active' or numeric 1. We use the existing string convention for new rows.
$insertStmt = mysqli_prepare(
    $conn,
    "INSERT INTO branches (salon_id, name, status, created_at, updated_at) VALUES (?, ?, 'active', NOW(), NOW())"
);

if(!$insertStmt){
    http_response_code(500);
    echo json_encode(["status" => false, "message" => "Could not prepare branch insert"]);
    exit;
}

mysqli_stmt_bind_param($insertStmt, "is", $salonId, $name);
$inserted = mysqli_stmt_execute($insertStmt);
$newBranchId = mysqli_insert_id($conn);
$dbError = mysqli_stmt_error($insertStmt);
mysqli_stmt_close($insertStmt);

if(!$inserted){
    http_response_code(500);
    echo json_encode([
        "status" => false,
        "message" => $dbError ?: "Could not add branch"
    ]);
    exit;
}

echo json_encode([
    "status" => true,
    "message" => "Branch added successfully",
    "data" => [
        "id" => (int)$newBranchId,
        "name" => $name,
        "salon_id" => $salonId,
        "status" => "active"
    ]
]);

?>
