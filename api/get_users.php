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



$role = $decodedToken['data']['role'];

$salon_id = $decodedToken['data']['salon_id'] ?? null;



if($role=="super_admin" && empty($salon_id)){


    // no salon selected
    // show all

    $sql="
    SELECT 
    id,
    username,
    role,
    salon_id
    FROM users
    ORDER BY id DESC
    ";


}
else{


    // selected salon

    $sql="
    SELECT 
    id,
    username,
    role,
    salon_id
    FROM users
    WHERE salon_id='$salon_id'
    ORDER BY id DESC
    ";


}




$result=mysqli_query($conn,$sql);



$data=[];


while($row=mysqli_fetch_assoc($result)){

    $data[]=$row;

}


echo json_encode($data);

// header("Content-Type: application/json");

// include("../config/database.php");
// include("../middleware/verify_token.php");
// include("../middleware/authorize.php");


// // AUTH
// $decodedToken = verifyUserToken();

// checkRole(
//     $decodedToken,
//     [
//         "super_admin",
//         "admin"
//     ]
// );



// $role = $decodedToken['data']['role'] ?? "";

// $salon_id = $decodedToken['data']['salon_id'] ?? null;



// /*
// ====================================
// SUPER ADMIN LOGIC
// ====================================

// 1. No salon selected
//    => show all users

// 2. Salon selected
//    => show selected salon users

// */


// if($role=="super_admin" && empty($salon_id)){


//     $sql = "
//     SELECT 
//     id,
//     username,
//     role,
//     salon_id

//     FROM users
//     ORDER BY id DESC
//     ";


// }

// else{


//     $sql = "
//     SELECT 
//     id,
//     username,
//     role,
//     salon_id

//     FROM users

//     WHERE salon_id='$salon_id'

//     ORDER BY id DESC
//     ";


// }



// $result = mysqli_query($conn,$sql);



// if(!$result){

//     echo json_encode([
//         "status"=>false,
//         "message"=>mysqli_error($conn)
//     ]);

//     exit;
// }



// $data=[];



// while($row=mysqli_fetch_assoc($result)){


//     $data[]=$row;


// }



// echo json_encode($data);


?>
