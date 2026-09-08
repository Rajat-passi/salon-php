<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin"]);

$data = json_decode(file_get_contents("php://input"), true);

$user_id = (int)($data['user_id'] ?? 0);
$new_role = $data['role'] ?? null;

if(!$user_id || !$new_role){
    http_response_code(400);
    echo json_encode([
        "status" => false,
        "message" => "user_id and role required"
    ]);
    exit;
}

$allowedRoles = ["admin", "user", "staff", "super_admin"];
if(!in_array($new_role, $allowedRoles, true)){
    http_response_code(400);
    echo json_encode([
        "status" => false,
        "message" => "Invalid role"
    ]);
    exit;
}

$loggedInRole = $decodedToken['data']['role'] ?? '';
$loggedInSalonId = $decodedToken['data']['salon_id'] ?? null;

$target = mysqli_query($conn, "SELECT role, salon_id FROM users WHERE id='$user_id'");
$targetRow = mysqli_fetch_assoc($target);

if(!$targetRow){
    http_response_code(404);
    echo json_encode(["status" => false, "message" => "User not found"]);
    exit;
}

// ALL of these checks must happen - and must `exit` - BEFORE the UPDATE
// query runs. (Previously, the UPDATE ran first, and this permission
// check only ran - and only warned the client - afterward, by which
// point an "admin" had already successfully promoted the target user to
// super_admin in the database. The check was cosmetic, not a real guard.)
if($loggedInRole === "admin"){
    if($targetRow['role'] === "super_admin"){
        http_response_code(403);
        echo json_encode([
            "status" => false,
            "message" => "Admin cannot modify a super admin"
        ]);
        exit;
    }
    if($new_role === "super_admin"){
        http_response_code(403);
        echo json_encode([
            "status" => false,
            "message" => "Admin cannot assign the super admin role"
        ]);
        exit;
    }
    if((string)$targetRow['salon_id'] !== (string)$loggedInSalonId){
        http_response_code(403);
        echo json_encode([
            "status" => false,
            "message" => "You cannot modify a user outside your salon"
        ]);
        exit;
    }
}

$new_role = mysqli_real_escape_string($conn, $new_role);
$query = "UPDATE users SET role='$new_role' WHERE id='$user_id'";
$result = mysqli_query($conn, $query);

if($result){
    echo json_encode([
        "status" => true,
        "message" => "Role updated successfully"
    ]);
} else {
    http_response_code(500);
    echo json_encode([
        "status" => false,
        "message" => "Database update failed"
    ]);
}
exit;

?>
