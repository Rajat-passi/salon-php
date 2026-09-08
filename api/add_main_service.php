<?php



ini_set('display_errors',1);
ini_set('display_startup_errors',1);
error_reporting(E_ALL);

// ---------------------------------------------------------------------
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



$data=json_decode(
file_get_contents("php://input"),
true
);



$name=mysqli_real_escape_string(
$conn,
trim($data['service_name'])
);

// ---------------------------------------------
$salon_id = intval($data['salon_id'] ?? 0);
// $salon_id = $data['salon_id'] ?? null;


// if(!$salon_id){
if($salon_id <= 0){

echo json_encode([

"status"=>false,

"message"=>"Salon ID missing"

]);

exit;

}
// $salon_id = $data['salon_id'];
// ---------------------------------------------

$status=$data['status'] ?? "Active";




// 🔥 DUPLICATE CHECK

$check=mysqli_query(
$conn,

"SELECT id FROM main_services 
WHERE service_name='$name'

AND salon_id='$salon_id'"
);



if(mysqli_num_rows($check)>0){


http_response_code(409);


echo json_encode([

"status"=>false,

"message"=>"Main Service already exists"

]);


exit;


}


$sql="
INSERT INTO main_services
(
salon_id,
service_name,
status
)

VALUES

(
'$salon_id',
'$name',
'$status'
)

";





if(mysqli_query($conn,$sql)){


echo json_encode([

"status"=>true,

"message"=>"Main Service Added Successfully",

"salon_id"=>$salon_id

]);

exit;

}

else{


echo json_encode([

"status"=>false,

"message"=>mysqli_error($conn)

]);

exit;

}

// ---------------------------------------------------------------------

// header("Content-Type: application/json");

// include("../config/database.php");
// include("../middleware/verify_token.php");
// include("../middleware/authorize.php");


// $decodedToken = verifyUserToken();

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


// $name=mysqli_real_escape_string(
// $conn,
// $data['service_name']
// );


// $status=$data['status'] ?? "active";


// $sql="
// INSERT INTO main_services
// (service_name,status)

// VALUES
// ('$name','$status')
// ";


// if(mysqli_query($conn,$sql)){


// echo json_encode([

// "status"=>true,

// "message"=>"Main Service Added"

// ]);


// }else{


// echo json_encode([

// "status"=>false,

// "message"=>"Failed"

// ]);


// }


?>


