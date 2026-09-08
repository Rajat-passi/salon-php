<?php

function productResponse($statusCode, $payload){
    http_response_code($statusCode);
    echo json_encode($payload);
    exit;
}

function productReadJson(){
    $data = json_decode(file_get_contents("php://input"), true);

    if(!is_array($data)){
        productResponse(400, [
            "status" => false,
            "message" => "Invalid request payload"
        ]);
    }

    return $data;
}

function productRequireFields($data, $fields){
    foreach($fields as $field){
        if(!array_key_exists($field, $data) || trim((string)$data[$field]) === ""){
            productResponse(400, [
                "status" => false,
                "message" => "All fields are required"
            ]);
        }
    }
}

function productValidateStatus($status){
    if(!in_array($status, ["Active", "Inactive"], true)){
        productResponse(400, [
            "status" => false,
            "message" => "Status must be Active or Inactive"
        ]);
    }
}

function productValidateNumber($value, $fieldName){
    if(!is_numeric($value) || $value < 0){
        productResponse(400, [
            "status" => false,
            "message" => "$fieldName must be a valid number"
        ]);
    }
}

function productEscape($conn, $value){
    return mysqli_real_escape_string($conn, trim((string)$value));
}

// Mirrors how get_brands.php already scopes reads: a super_admin with no
// salon selected sees everything, everyone else is locked to their own
// salon_id from the token. Used to add the same scoping to writes
// (update/delete), which previously had none.
function productSalonId($decodedToken){
    $role = $decodedToken['data']['role'] ?? '';
    $salonId = $decodedToken['data']['salon_id'] ?? null;
    if($role === "super_admin" && empty($salonId)){
        return null;
    }
    return $salonId ? (int)$salonId : null;
}

function productCode($prefix, $id){
    return $prefix . str_pad((int)$id, 4, "0", STR_PAD_LEFT);
}

function productNumericId($value, $prefix){
    $value = strtoupper(trim((string)$value));

    if($value === ""){
        return null;
    }

    if(ctype_digit($value)){
        return (int)$value;
    }

    if(strpos($value, $prefix) === 0){
        $number = substr($value, strlen($prefix));

        if(ctype_digit($number)){
            return (int)$number;
        }
    }

    return null;
}

function productRequestId($data, $prefix){
    $value = $data['real_id'] ?? $data['id'] ?? $data['product_id'] ?? $data['brand_id'] ?? null;
    $id = productNumericId($value, $prefix);

    if(!$id){
        productResponse(400, [
            "status" => false,
            "message" => "Valid ID is required"
        ]);
    }

    return $id;
}

function productAppendLikeFilter(&$sql, $conn, $column, $value){
    if(trim((string)$value) !== ""){
        $value = productEscape($conn, $value);
        $sql .= " AND $column LIKE '%$value%'";
    }
}

function productBrandRow($row){
    $realId = (int)$row['id'];
    $code = productCode("BR", $realId);

    $row['real_id'] = $realId;
    $row['brand_id'] = $code;
    $row['id'] = $code;

    return $row;
}

function productPurchaseRow($row){
    $realId = (int)$row['id'];
    $code = productCode("PP", $realId);

    $row['real_id'] = $realId;
    $row['id'] = $code;
    $row['product_id'] = $code;

    return $row;
}

function productRetailRow($row){
    $realId = (int)$row['id'];
    $code = productCode("RP", $realId);

    $row['real_id'] = $realId;
    $row['id'] = $code;
    $row['product_id'] = $code;

    return $row;
}

?>
