<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("service_helpers.php");

$decodedToken = verifyUserToken();

checkRole(
    $decodedToken,
    [
        "super_admin",
        "admin",
        "user",
        "staff"
    ]
);

$salon_id = requestSalonId($_GET);
ensureSalonAccess($decodedToken, $salon_id);

// SQL query
$result = mysqli_query(
    $conn,
    "SELECT * FROM main_services
     WHERE salon_id='$salon_id'
     ORDER BY id DESC"
);

if(!$result){
    respondJson(false, mysqli_error($conn), 500);
}

$data = [];

while($row = mysqli_fetch_assoc($result)){
    $data[] = $row;
}

echo json_encode([
    "status" => true,
    "data" => $data
]);


// header("Content-Type: application/json");

// include("../config/database.php");
// include("../middleware/verify_token.php");
// include("../middleware/authorize.php");


// $decodedToken=verifyUserToken();


// checkRole(
// $decodedToken,
// [
// "super_admin",
// "admin",
// "user",
// "staff"
// ]
// );



// $result=mysqli_query(
// $conn,
// "SELECT * FROM main_services ORDER BY id DESC"
// );



// $data=[];


// while($row=mysqli_fetch_assoc($result)){


// $data[]=$row;


// }



// echo json_encode([

// "status"=>true,

// "data"=>$data

// ]);


?>


