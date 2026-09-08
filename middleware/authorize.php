<?php

function checkRole($decodedToken, $allowedRoles){

    $role = $decodedToken['data']['role'] ?? null;

    if(!$role){
        http_response_code(401);
        echo json_encode([
            "status" => false,
            "message" => "Role missing in token"
        ]);
        exit;
    }

    if(!in_array($role, $allowedRoles)){

        http_response_code(403);

        echo json_encode([
            "status" => false,
            "message" => "Access Denied"
        ]);
        exit;
    }
}

// ------------------------------------------------------------------

// function checkRole($decodedToken, $allowedRoles){

//     $role = $decodedToken['data']['role'];

//     if(!in_array($role, $allowedRoles)){

//         http_response_code(403);

//         echo json_encode([
//             "status" => false,
//             "message" => "Access Denied"
//         ]);
//         exit;
//     }
// }
