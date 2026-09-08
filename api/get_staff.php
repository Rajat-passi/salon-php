<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("commission_helpers.php");

commissionEnsureSchema($conn);

// 🔥 VERIFY TOKEN
$decodedToken = verifyUserToken();

// 🔥 ROLE CHECK
checkRole($decodedToken, ["super_admin","admin","user","staff"]);

$user_id  = $decodedToken['data']['user_id'] ?? null;
$salon_id = $decodedToken['data']['salon_id'] ?? null;
$role     = $decodedToken['data']['role'] ?? null;

if(!$user_id){
    http_response_code(401);
    echo json_encode([
        "status" => false,
        "message" => "Invalid user"
    ]);
    exit;
}

/* ---------------- BASE QUERY ---------------- */


$role = $decodedToken['data']['role'] ?? '';
$salon_id = $decodedToken['data']['salon_id'] ?? null;

if(
    $role != "super_admin"
    &&
    empty($salon_id)
){

    http_response_code(400);

    echo json_encode([
        "status"=>false,
        "message"=>"Salon not selected"
    ]);

    exit;

}


// if(!$salon_id){

//     http_response_code(400);

//     echo json_encode([
//         "status"=>false,
//         "message"=>"Salon not selected"
//     ]);

//     exit;

// }


// 🔥 EVERY ROLE ONLY CURRENT SALON DATA

// $sql = "SELECT * FROM staff 
//         WHERE salon_id='$salon_id'";

if($role === "super_admin" && empty($salon_id)){


    // 🔥 No salon selected
    // Show all salons

    $sql = "SELECT s.*, u.username AS account_username FROM staff s LEFT JOIN users u ON u.id=s.user_id";


}
else{


    // 🔥 Salon selected

    $sql = "SELECT s.*, u.username AS account_username FROM staff s LEFT JOIN users u ON u.id=s.user_id 
            WHERE s.salon_id='$salon_id'";


}

// /* ---------------- BASE QUERY ---------------- */

// // if($role === "super_admin"){
// //     // 🔥 SUPER ADMIN CAN SEE ALL STAFF
// //     $sql = "SELECT s.*, u.username AS account_username FROM staff s LEFT JOIN users u ON u.id=s.user_id";
// // }

// if($role === "super_admin"){


// $sql = 
// "SELECT * FROM staff 
// WHERE salon_id='$salon_id'";


// }
// else {


// $sql =
// "SELECT * FROM staff 
// WHERE salon_id='$salon_id'";


// }

//  else {
//     // 🔥 ADMIN ONLY HIS SALON
//     $sql = "SELECT * FROM staff WHERE salon_id='$salon_id'";
// }

/* ---------------- FILTERS ---------------- */

if(!empty($_GET['role'])){
    $role_filter = $_GET['role'];
    $sql .= " AND s.role LIKE '%$role_filter%'";
}

if(!empty($_GET['email'])){
    $email = $_GET['email'];
    $sql .= " AND s.email LIKE '%$email%'";
}

if(!empty($_GET['working_hours'])){
    $wh = $_GET['working_hours'];
    $sql .= " AND s.working_hours LIKE '%$wh%'";
}

if(!empty($_GET['reporting_manager'])){
    $rm = $_GET['reporting_manager'];
    $sql .= " AND s.reporting_manager LIKE '%$rm%'";
}

/* ---------------- EXECUTE ---------------- */

$result = mysqli_query($conn, $sql);

if(mysqli_num_rows($result) == 0){

    http_response_code(404);

    echo json_encode([
        "status" => false,
        "message" => "No staff found"
    ]);
    exit;
}

/* ---------------- RESPONSE ---------------- */

$data = [];

while($row = mysqli_fetch_assoc($result)){

    $row['real_id'] = $row['id'];
    $row['id'] = "SS" . str_pad($row['id'], 4, "0", STR_PAD_LEFT);

    // Never expose the password hash through the staff-list API.
    unset($row['password']);
    if (empty($row['username']) && !empty($row['account_username'])) {
        $row['username'] = $row['account_username'];
    }
    unset($row['account_username']);

    $data[] = $row;
}

echo json_encode($data);




// ----------------------------------------------------------------------------------------------------------------

// header("Content-Type: application/json");

// include("../config/database.php");
// include("../middleware/verify_token.php");
// include("../middleware/authorize.php");

// // 🔥 FIRST: VERIFY TOKEN
// $decodedToken = verifyUserToken();

// // 🔥 THEN: ROLE CHECK
// checkRole($decodedToken, ["super_admin","admin","user","staff"]);

// $user_id = $decodedToken['data']['user_id'] ?? null;

// if(!$user_id){
//     http_response_code(401);
//     echo json_encode([
//         "status" => false,
//         "message" => "Invalid user"
//     ]);
//     exit;
// }

// /* ---------------- FILTERS ---------------- */

// $role = $_GET['role'] ?? '';
// $email = $_GET['email'] ?? '';
// $working_hours = $_GET['working_hours'] ?? '';
// $reporting_manager = $_GET['reporting_manager'] ?? '';

// $sql = "SELECT * FROM staff WHERE user_id='$user_id'";

// if($role != ''){
//     $sql .= " AND s.role LIKE '%$role%'";
// }

// if($email != ''){
//     $sql .= " AND s.email LIKE '%$email%'";
// }

// if($working_hours != ''){
//     $sql .= " AND s.working_hours LIKE '%$working_hours%'";
// }

// if($reporting_manager != ''){
//     $sql .= " AND s.reporting_manager LIKE '%$reporting_manager%'";
// }

// $result = mysqli_query($conn, $sql);

// /* ---------------- NO DATA ---------------- */

// if(mysqli_num_rows($result) == 0){

//     http_response_code(404);

//     echo json_encode([
//         "status" => false,
//         "message" => "No staff found"
//     ]);
//     exit;
// }

// /* ---------------- DATA ---------------- */

// $data = [];

// while($row = mysqli_fetch_assoc($result)){

//     $row['real_id'] = $row['id'];

//     $row['id'] = "SS" . str_pad($row['id'], 4, "0", STR_PAD_LEFT);

//     $data[] = $row;
// }

// echo json_encode($data);

?>