<?php

// include("../config/database.php");
// include("../jwt/jwt_handler.php");

// $jwt = new JWTHandler();

// $input = file_get_contents("php://input");
// $data = json_decode($input, true);

// if(!$data){
//     http_response_code(400);
//     echo json_encode([
//         "status" => false,
//         "message" => "Invalid request payload"
//     ]);
//     exit;
// }

// $username = $data['username'] ?? null;
// $password = $data['password'] ?? null;
// $password = md5($password);

// if(!$username || !$password){
//     http_response_code(400);
//     echo json_encode([
//         "status" => false,
//         "message" => "Username and Password required"
//     ]);
//     exit;
// }


// $query = "SELECT * FROM users 
//           WHERE username='$username' 
//           AND password='$password'";

// $result = mysqli_query($conn,$query);


// if(mysqli_num_rows($result) > 0){

//     $user = mysqli_fetch_assoc($result);

    

// if($user['role'] == "super_admin"){

//     $salon_id = null;

// }else{

//     $salon_id = $user['salon_id'];

// }

//     $token = $jwt->generateToken([
//     "user_id" => $user['id'],
//     "username" => $username,
//     "role" => $user['role'],
//     "salon_id" => $salon_id
//     // "salon_id" => $user['salon_id']
// ]);

//     http_response_code(200);

    

//     echo json_encode([
//     "status" => true,
//     "token" => $token,
//     "role" => $user['role'],
// "salon_id" => $user['salon_id']
//     // "role" => $user['role']
// ]);

// }else{

//     http_response_code(401);

//     echo json_encode([
//         "status" => false,
//         "message" => "Invalid Login"
//     ]);
// }

// --------------------------------------------------------------------------------------------------------------

include("../config/database.php");
include("../jwt/jwt_handler.php");


$data=json_decode(
file_get_contents("php://input"),
true
);


$username=$data['username'];
$password=$data['password'];



$query="
SELECT * FROM users
WHERE BINARY username='$username'
OR email='$username'
";


$result=mysqli_query($conn,$query);


if(mysqli_num_rows($result)>0){


$user=mysqli_fetch_assoc($result);



// if(password_verify($password,$user['password'])){

if(
    password_verify($password,$user['password'])
    ||
    md5($password)==$user['password']
){


$jwt=new JWTHandler();



$token=$jwt->generateToken([

"user_id"=>$user['id'],

"username"=>$user['username'],

"email"=>$user['email'],

"role"=>$user['role'],

// Super admin is global; an old users.salon_id value must never scope it.
"salon_id"=>($user['role'] === 'super_admin' ? null : $user['salon_id'])

]);

// -----------------------------------------
echo json_encode([

"status"=>true,

"token"=>$token,

"role"=>$user['role'],

"username"=>$user['username'],

"salon_id"=>($user['role'] === 'super_admin' ? null : $user['salon_id'])

]);
// -----------------------------------------


// echo json_encode([

// "status"=>true,

// "token"=>$token

// ]);


}else{


echo json_encode([

"status"=>false,

"message"=>"Wrong password"

]);

}


}

else{


echo json_encode([

"status"=>false,

"message"=>"User not found"

]);


}

?>