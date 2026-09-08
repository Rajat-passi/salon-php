<?php

include("../config/database.php");
include("../middleware/verify_token.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin","admin"]);

$user_id = $decodedToken['data']['user_id'] ?? null;

if(!$user_id){
    die("Invalid User");
}

/* ---------------- FILTERS ---------------- */

$role = $_GET['role'] ?? '';
$email = $_GET['email'] ?? '';
$working_hours = $_GET['working_hours'] ?? '';
$reporting_manager = $_GET['reporting_manager'] ?? '';

/* ---------------- QUERY ---------------- */

$sql = "SELECT * FROM staff WHERE user_id='$user_id'";

if($role != ''){
    $sql .= " AND role LIKE '%$role%'";
}

if($email != ''){
    $sql .= " AND email LIKE '%$email%'";
}

if($working_hours != ''){
    $sql .= " AND working_hours LIKE '%$working_hours%'";
}

if($reporting_manager != ''){
    $sql .= " AND reporting_manager LIKE '%$reporting_manager%'";
}

$result = mysqli_query($conn, $sql);

// ---------------------------------------------------------------
if(mysqli_num_rows($result) == 0){

    http_response_code(404);

    echo json_encode([
        "status" => false,
        "message" => "No staff available to export"
    ]);
    exit;
}
// ---------------------------------------------------------------

/* ---------------- CSV DOWNLOAD ---------------- */

header('Content-Type: text/csv');
header('Content-Disposition: attachment; filename="staff_list.csv"');

$output = fopen("php://output", "w");

/* CSV HEADERS */

fputcsv($output, [
    'ID',
    'Staff Name',
    'Email',
    'Phone',
    'Role',
    'Working Hours',
    'Week Off',
    'Reporting Manager',
    'Commission %',
    'Status'
]);

/* CSV DATA */

while($row = mysqli_fetch_assoc($result)){

    fputcsv($output, [
        $row['id'],
        $row['staff_name'],
        $row['email'],
        $row['phone'],
        $row['role'],
        $row['working_hours'],
        $row['week_off'],
        $row['reporting_manager'],
        $row['commission_percent'] ?? 0,
        $row['status']
    ]);
}

fclose($output);

?>
