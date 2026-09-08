<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../config/account_registration.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin"]);

$data = json_decode(file_get_contents("php://input"), true);

$username = trim($data['username'] ?? '');
$email    = trim($data['email'] ?? '');
$password = (string)($data['password'] ?? '');
$role     = $data['role'] ?? 'user';

if(empty($username) || empty($email) || empty($password)){
    echo json_encode([
        "status" => false,
        "message" => "Username, email and password are required"
    ]);
    exit;
}

if(!filter_var($email, FILTER_VALIDATE_EMAIL)){
    echo json_encode(["status" => false, "message" => "Enter a valid email address"]);
    exit;
}

if(strlen($password) < 8){
    echo json_encode(["status" => false, "message" => "Password must be at least 8 characters"]);
    exit;
}

// Only a super_admin may create another super_admin account. An "admin"
// trying to self-escalate (or escalate anyone else) by passing
// role=super_admin must be blocked here, before anything is written.
$loggedInRole = $decodedToken['data']['role'] ?? '';
$allowedRoles = ["admin", "user", "staff"];
if($loggedInRole === "super_admin"){
    $allowedRoles[] = "super_admin";
}

if(!in_array($role, $allowedRoles, true)){
    http_response_code(403);
    echo json_encode(["status" => false, "message" => "You are not allowed to assign that role"]);
    exit;
}

$username = mysqli_real_escape_string($conn, $username);
$email = mysqli_real_escape_string($conn, $email);
$role = mysqli_real_escape_string($conn, $role);

$check = mysqli_query($conn, "SELECT id FROM users WHERE email='$email'");
if($check && mysqli_num_rows($check) > 0){
    echo json_encode([
        "status" => false,
        "message" => "Email already exists"
    ]);
    exit;
}

$hashedPassword = password_hash($password, PASSWORD_DEFAULT);

// A regular admin can only create users under their own salon. A
// super_admin may either assign an existing salon_id or, when no salon is
// supplied, create a fresh salon for the new non-super-admin account.
if($loggedInRole === "super_admin"){
    $salon_id = !empty($data['salon_id'])
        ? (int)$data['salon_id']
        : null;
} else {
    $salon_id = $decodedToken['data']['salon_id'] ?? null;
}

mysqli_begin_transaction($conn);

// Standalone account creation must never leave a normal account with a
// NULL salon_id. Super-admin accounts are the only exception.
if($salon_id === null && $role !== "super_admin"){
    $salon_id = createSalonForAccount($conn, $username);

    if($salon_id === false){
        mysqli_rollback($conn);
        echo json_encode([
            "status" => false,
            "message" => "Could not create salon for this account"
        ]);
        exit;
    }
}

$salonValue = $salon_id !== null ? (string)(int)$salon_id : "NULL";

$query = "
INSERT INTO users (username, email, password, role, salon_id)
VALUES ('$username', '$email', '$hashedPassword', '$role', $salonValue)
";

if(mysqli_query($conn, $query)){
    mysqli_commit($conn);
    echo json_encode([
        "status" => true,
        "message" => "User added successfully",
        "salon_id" => $salon_id
    ]);
} else {
    mysqli_rollback($conn);
    echo json_encode([
        "status" => false,
        "message" => "Database error"
    ]);
}

?>
