<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");

$decodedToken = verifyUserToken();
// Deleting a login account is high-stakes - restrict to super_admin/admin
// only. (Previously this file had NO role check at all: any logged-in
// user, including "staff", could delete any user account by id.)
checkRole($decodedToken, ["super_admin", "admin"]);

$loggedInRole = $decodedToken['data']['role'] ?? '';
$loggedInUserId = (int)($decodedToken['data']['user_id'] ?? 0);
$loggedInSalonId = $decodedToken['data']['salon_id'] ?? null;

$data = json_decode(file_get_contents("php://input"), true);
$id = (int)($data['id'] ?? 0);

if($id <= 0){
    echo json_encode(["status" => false, "message" => "Valid ID is required"]);
    exit;
}

if($id === $loggedInUserId){
    echo json_encode(["status" => false, "message" => "You cannot delete your own account"]);
    exit;
}

/* STEP 1: GET USER (and enforce scoping) */
$get = mysqli_query($conn, "SELECT * FROM users WHERE id='$id'");
$row = mysqli_fetch_assoc($get);

if(!$row){
    echo json_encode([
        "status" => false,
        "message" => "User not found"
    ]);
    exit;
}

// A regular admin may only delete users within their own salon, and may
// never delete a super_admin account. A super_admin can act on any salon.
if($loggedInRole !== "super_admin"){
    if($row['role'] === "super_admin"){
        http_response_code(403);
        echo json_encode(["status" => false, "message" => "You cannot delete a super admin account"]);
        exit;
    }
    if((string)$row['salon_id'] !== (string)$loggedInSalonId){
        http_response_code(403);
        echo json_encode(["status" => false, "message" => "You cannot delete a user outside your salon"]);
        exit;
    }
}

/* STEP 2: MOVE TO HISTORY */
$history = "INSERT INTO users_delete_history (
    original_id,
    username,
    password
) VALUES (
    '{$row['id']}',
    '{$row['username']}',
    '{$row['password']}'
)";

mysqli_query($conn, $history);

/* STEP 3: DELETE */
$delete = "DELETE FROM users WHERE id='$id'";

if(mysqli_query($conn, $delete)){
    echo json_encode([
        "status" => true,
        "message" => "User moved to history & deleted"
    ]);
}else{
    echo json_encode([
        "status" => false,
        "message" => "Delete failed"
    ]);
}

?>
