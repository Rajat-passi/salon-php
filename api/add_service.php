<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");

$decodedToken = verifyUserToken();

checkRole(
    $decodedToken,
    [
        "super_admin",
        "admin"
    ]
);

$data = json_decode(
    file_get_contents("php://input"),
    true
);

// ✅ New line add
$salon_id = $data['salon_id'];

$main_id = $data['main_service_id'];

$name = mysqli_real_escape_string(
    $conn,
    $data['service_name']
);

$price = $data['price'] ?? 0;
$duration = $data['duration'] ?? "";
// New services are always added with the project's default GST rate of 5%.
$gst_percent = 5.00;

// ---------------------------------------------------------------------
// 🔥 DUPLICATE SERVICE CHECK

$check = mysqli_query(
    $conn,
    "SELECT id FROM services
     WHERE main_service_id='$main_id'

AND service_name='$name'

AND salon_id='$salon_id'"
);

if(mysqli_num_rows($check) > 0){

    http_response_code(409);

    echo json_encode([
        "status" => false,
        "message" => "Service already exists for this Main Service"
    ]);

    exit;
}
// ---------------------------------------------------------------------

// ✅ salon_id add kiya gaya hai
$sql = "
INSERT INTO services
(
    salon_id,
    main_service_id,
    service_name,
    price,
    duration,
    gst_percent
)
VALUES
(
    '$salon_id',
    '$main_id',
    '$name',
    '$price',
    '$duration',
    '$gst_percent'
)
";

if(mysqli_query($conn, $sql)){

    echo json_encode([
        "status" => true,
        "message" => "Service Added"
    ]);
}


// header("Content-Type: application/json");


// include("../config/database.php");
// include("../middleware/verify_token.php");
// include("../middleware/authorize.php");



// $decodedToken=verifyUserToken();


// checkRole(
// $decodedToken,
// [
// "super_admin",
// "admin"
// ]
// );



// $data=json_decode(
// file_get_contents("php://input"),
// true
// );



// $main_id=$data['main_service_id'];

// $name=mysqli_real_escape_string(
// $conn,
// $data['service_name']
// );


// $price=$data['price'] ?? 0;

// $duration=$data['duration'] ?? "";

// // ---------------------------------------------------------------------
// // 🔥 DUPLICATE SERVICE CHECK


// $check=mysqli_query(

// $conn,


// "SELECT id FROM services

// WHERE 

// main_service_id='$main_id'

// AND

// service_name='$name'"

// );



// if(mysqli_num_rows($check)>0){



// http_response_code(409);



// echo json_encode([


// "status"=>false,


// "message"=>"Service already exists for this Main Service"


// ]);



// exit;


// }
// // ---------------------------------------------------------------------



// $sql="
// INSERT INTO services
// (
// main_service_id,
// service_name,
// price,
// duration
// )

// VALUES

// (
// '$main_id',
// '$name',
// '$price',
// '$duration'
// )

// ";



// if(mysqli_query($conn,$sql)){


// echo json_encode([

// "status"=>true,

// "message"=>"Service Added"

// ]);


// }


?>


