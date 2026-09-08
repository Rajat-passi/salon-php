<?php

// include("../config/database.php");
// include("../middleware/verify_token.php");

// $data = json_decode(
//     file_get_contents("php://input")
// );

// $query = "DELETE FROM staff
//           WHERE id='$data->id'";

// if(mysqli_query($conn,$query)){

//     echo json_encode([
//         "message" => "Deleted"
//     ]);

// }else{

//     echo json_encode([
//         "message" => "Failed"
//     ]);
// }

// echo json_encode($data);
// exit;

// ------------------------------------------------------------------------------------------

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");

// ---------------------------------------------------
include("../middleware/authorize.php");

$decodedToken = verifyUserToken();

// checkRole($decodedToken, ["super_admin","admin","user"]);
checkRole($decodedToken, ["super_admin","admin"]);
// ---------------------------------------------------

$user_id = $decodedToken['data']['user_id'];
$salon_id = $decodedToken['data']['salon_id'] ?? null;


$data = json_decode(file_get_contents("php://input"), true);

$id = intval($data['id'] ?? 0);
if($id <= 0){
    echo json_encode(["status" => false, "message" => "Valid ID is required"]);
    exit;
}

$scopeSql = " WHERE id='$id'";
if(!empty($salon_id)){
    $scopeSql .= " AND salon_id='" . intval($salon_id) . "'";
}

/* STEP 1: GET EXISTING STAFF */
$get = mysqli_query($conn, "SELECT * FROM staff" . $scopeSql);
$row = mysqli_fetch_assoc($get);

if(!$row){
    echo json_encode([
        "status" => false,
        "message" => "Staff not found"
    ]);
    exit;
}

/* STEP 2: MOVE TO HISTORY TABLE */
$historyQuery = "INSERT INTO staff_delete_history (
    original_id,
    user_id,
    staff_name,
    email,
    phone,
    role,
    working_hours,
    week_off,
    reporting_manager,
    status
) VALUES (
    '{$row['id']}',
    '{$row['user_id']}',
    '{$row['staff_name']}',
    '{$row['email']}',
    '{$row['phone']}',
    '{$row['role']}',
    '{$row['working_hours']}',
    '{$row['week_off']}',
    '{$row['reporting_manager']}',
    '{$row['status']}'
)";

mysqli_query($conn, $historyQuery);

/* STEP 3: DELETE FROM MAIN TABLE */
$deleteQuery = "DELETE FROM staff" . $scopeSql;

if(mysqli_query($conn, $deleteQuery)){
    // Staff created through the payroll/staff flow has its own login account.
    // Remove that account when it is no longer linked to any staff row.
    // Never remove admin/user accounts just because they were historically
    // linked to a staff row.
    $linkedUserId = intval($row['user_id'] ?? 0);
    if($linkedUserId > 0){
        $remaining = mysqli_query($conn, "SELECT COUNT(*) AS c FROM staff WHERE user_id='" . $linkedUserId . "'");
        $remainingCount = $remaining ? intval(mysqli_fetch_assoc($remaining)['c'] ?? 0) : 1;
        if($remainingCount === 0){
            $u = mysqli_query($conn, "SELECT role FROM users WHERE id='" . $linkedUserId . "' LIMIT 1");
            $ur = $u ? mysqli_fetch_assoc($u) : null;
            if($ur && ($ur['role'] ?? '') === 'staff'){
                mysqli_query($conn, "DELETE FROM users WHERE id='" . $linkedUserId . "' AND role='staff'");
            }
        }
    }

    echo json_encode([
        "status" => true,
        "message" => "Staff moved to history and deleted"
    ]);
}else{
    echo json_encode([
        "status" => false,
        "message" => "Delete failed"
    ]);
}

// ------------------------------------------------------------

// header("Content-Type: application/json");

// include("../config/database.php");
// include("../middleware/verify_token.php");

// $decodedToken = verifyUserToken();

// $data = json_decode(file_get_contents("php://input"));

// $id = intval($data->id);

// $query = "DELETE FROM staff WHERE id='$id'";

// if(mysqli_query($conn,$query)){

//     echo json_encode([
//         "status" => true,
//         "message" => "Deleted Successfully"
//     ]);

// }else{

//     echo json_encode([
//         "status" => false,
//         "message" => "Delete Failed"
//     ]);
// }

?>