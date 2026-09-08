<?php

// // --------------------------
// ini_set('display_errors',1);
// // ini_set('display_errors',0);
// ini_set('display_startup_errors',1);
// error_reporting(E_ALL);
// // --------------------------

// header("Content-Type: application/json");

// include("../config/database.php");
// include("../middleware/verify_token.php");
// include("../jwt/jwt_handler.php");

header("Content-Type: application/json");

error_reporting(E_ALL);
ini_set('display_errors', 1);

include("../config/database.php");
require_once("../middleware/verify_token.php");
// include_once("../jwt/jwt_handler.php");
// include_once("../middleware/verify_token.php");


try{


    $decodedToken = verifyUserToken();


    if(!$decodedToken){

        http_response_code(401);

        echo json_encode([
            "status"=>false,
            "message"=>"Invalid token"
        ]);

        exit;
    }



    $role = $decodedToken['data']['role'] ?? "";



    if($role !== "super_admin"){

        http_response_code(403);

        echo json_encode([
            "status"=>false,
            "message"=>"Only Super Admin can switch salon"
        ]);

        exit;
    }



    $input = file_get_contents("php://input");


    $data = json_decode($input,true);



    if(!isset($data['salon_id'])){


        http_response_code(400);


        echo json_encode([

            "status"=>false,

            "message"=>"Salon id missing"

        ]);


        exit;

    }



    $salon_id = intval($data['salon_id']);



    $query = 
    "SELECT id FROM salons WHERE id='$salon_id'";


    $result = mysqli_query($conn,$query);



    if(!$result){


        throw new Exception(mysqli_error($conn));

    }



    if(mysqli_num_rows($result)==0){


        http_response_code(404);


        echo json_encode([

            "status"=>false,

            "message"=>"Salon not found"

        ]);


        exit;

    }

// --------------------
// if(!class_exists("JWTHandler")){

//     echo json_encode([
//         "status"=>false,
//         "message"=>"JWT Class Missing"
//     ]);

//     exit;
// }
// // --------------------


//     $jwt = new JWTHandler();



//     $newToken = $jwt->generateToken([


//         "user_id"=>$decodedToken['data']['user_id'],

//         "username"=>$decodedToken['data']['username'],

//         "role"=>"super_admin",

//         "salon_id"=>$salon_id,

//         "selected_salon"=>true,


//     ]);

// ----------------------------------------------
if(!class_exists("JWTHandler")){

    echo json_encode([
        "status"=>false,
        "message"=>"JWT Class Missing"
    ]);

    exit;
}


// -------------------------------
// TOKEN DATA
// -------------------------------

$user_id = $decodedToken['data']['user_id'];

$username = $decodedToken['data']['username'];


// -------------------------------
// CREATE NEW TOKEN
// -------------------------------

$jwt = new JWTHandler();


$newToken = $jwt->generateToken([


    "user_id"=>$user_id,

    "username"=>$username,

    "role"=>"super_admin",

    "salon_id"=>($salon_id=="" ? null : $salon_id),

    // "salon_id"=>$salon_id


]);
// ----------------------------------------------



    echo json_encode([


        "status"=>true,

        "message"=>"Salon switched successfully",

        "token"=>$newToken,

        "salon_id"=>$salon_id,

        "role"=>"super_admin"


    ]);



}

catch(Exception $e){


    http_response_code(500);


    echo json_encode([


        "status"=>false,

        "message"=>$e->getMessage()


    ]);

}

?>