<?php
header('Content-Type: application/json');
require_once('../config/database.php'); require_once('../middleware/verify_token.php'); require_once('../middleware/authorize.php'); require_once('staff_salary_helpers.php');
$token=salaryAuth($conn); $input=json_decode(file_get_contents('php://input'),true); $id=(int)($input['id']??0); $salonId=salarySalonId($token,$input['salon_id']??null);
if($id<=0 || $salonId<=0){http_response_code(400);echo json_encode(['status'=>false,'message'=>'Valid salary and salon are required']);exit;}
if(!mysqli_query($conn,"DELETE FROM staff_salaries WHERE id=$id AND salon_id=".(int)$salonId)){http_response_code(500);echo json_encode(['status'=>false,'message'=>mysqli_error($conn)]);exit;}
echo json_encode(['status'=>true,'message'=>'Salary record deleted']);
?>
