<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
// -----------------------------
include("service_helpers.php");
// -----------------------------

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

// ✅ salon_id GET request se lo (safe helper, avoids PHP warnings corrupting JSON)
$salon_id = requestSalonId($_GET);
ensureSalonAccess($decodedToken, $salon_id);

$sql = "

SELECT

services.*,

main_services.service_name AS main_service

FROM services

LEFT JOIN main_services

ON services.main_service_id =
main_services.id

WHERE services.salon_id='$salon_id'

ORDER BY services.id DESC

";

$result = mysqli_query($conn, $sql);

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



// $sql="

// SELECT 

// services.*,

// main_services.service_name AS main_service


// FROM services


// LEFT JOIN main_services

// ON services.main_service_id =
// main_services.id


// ORDER BY services.id DESC

// ";



// $result=mysqli_query($conn,$sql);



// $data=[];



// while($row=mysqli_fetch_assoc($result)){


// $data[]=$row;


// }



// echo json_encode([


// "status"=>true,


// "data"=>$data


// ]);


?>


